const debug = require('debug')('elasticsearch-articles-api-nodejs:Services->comments');
const { models: { Comment, Article } } = require('../models');
const { helper: { stringToBoolean } } = require('../libs');
const { commitAndSync, requireParent, MutationError } = require('./search-sync');

class CommentService {
  constructor() {
  }

  async getAll(offset=0, limit = 10, loadRelation = false, filter = {}, showTotal = false) {
    offset = parseInt(offset) || 0;
    if (isNaN(offset) || offset < 1)
      offset = 0;

    limit = parseInt(limit) || 0;

    if (isNaN(limit) || limit < 1 || limit > 50)
      limit = 10;

    try {
      var include = null;
      var exclude = null;

      if (stringToBoolean(loadRelation)) {
        include = [
          { model: Article, as: 'article' },
        ];
        exclude = ['article_id'];
      }

      const query = {
        include, where: filter, attributes: { exclude },
      };
      const comments = await Comment.findAll({ ...query, offset, limit, order: [['created_at', 'desc'], ['id', 'desc']] });

      if (stringToBoolean(showTotal))
        return { data: comments, total: await Comment.count(query) };
      else
        return comments;
    } catch (err) {
      debug('Error getAll');

      throw new Error(err, { cause: err });
    }
  }

  async getAllByArticle(id, offset = 0, limit = 10, showTotal = false) {
    offset = parseInt(offset) || 0;

    if (isNaN(offset) || offset < 1)
      offset = 0;

    limit = parseInt(limit) || 0;

    if (isNaN(limit) || limit < 1 || limit > 50)
      limit = 10;

    try {
      const query = {
        where: { article_id: id },
      };
      const comments = await Comment.findAll({ ...query, offset, limit, order: [['created_at', 'desc'], ['id', 'desc']] });

      if (stringToBoolean(showTotal))
        return { data: comments, total: await Comment.count(query) };
      else
        return comments;
    } catch (err) {
      debug('Error getAllByArticle');

      throw new Error(err, { cause: err });
    }
  }

  async getById(id, loadRelation = false) {
    if (!id) {
      debug('Please provide id.');

      return;
    }

    try {
      var include = null;
      var exclude = null;

      if (stringToBoolean(loadRelation)) {
        include = [
          { model: Article, as: 'article' },
        ];
        exclude = ['article_id'];
      }

      return await Comment.findByPk(id, { include, attributes: { exclude } });
    } catch (err) {
      debug('Error getById');

      throw new Error(err, { cause: err });
    }
  }

  async getByField(fieldName, fieldValue) {
    if (!fieldName) {
      debug('Please provide field name.');

      return;
    }

    if (!fieldValue) {
      debug('Please provide field value.');

      return;
    }

    var where = {};
    where[fieldName] = fieldValue;

    try {
      return await Comment.findOne({ where });
    } catch (err) {
      debug(`Error getByField: ${fieldName}`);

      throw new Error(err, { cause: err });
    }
  }

  async create(fields) {
    if (!fields || !Object.keys(fields).length) return;

    return commitAndSync('comments', async transaction => {
      const article_id = await requireParent(Article, fields.article_id, 'article_id', transaction);
      const record = await Comment.create({ ...fields, article_id }, { transaction });

      return { record, id: record.id, articleIds: [article_id] };
    });
  }

  async delete(id) {
    if (!id) return;

    return commitAndSync('comments', async transaction => {
      const record = await Comment.findByPk(id, { transaction });

      if (!record) return { id, articleIds: [] };

      const articleId = record.article_id;
      await record.destroy({ transaction });

      return { id: record.id, articleIds: [articleId] };
    });
  }

  async update(id, fields) {
    if (!id || !fields || !Object.keys(fields).length) return;

    return commitAndSync('comments', async transaction => {
      const record = await Comment.findByPk(id, { transaction });

      if (!record) throw new MutationError(404, 'NOT_FOUND', 'Resource not found.');

      const oldArticleId = record.article_id;
      const article_id = await requireParent(Article, fields.article_id === undefined ? record.article_id : fields.article_id, 'article_id', transaction);
      await record.update({ ...fields, article_id }, { transaction });

      return { record, id: record.id, articleIds: [oldArticleId, article_id] };
    });
  }

}

module.exports = new CommentService();
