const debug = require('debug')('elasticsearch-articles-api-nodejs:Services->authorships');
const { models: { Authorship, Article, Author } } = require('../models');
const { helper: { stringToBoolean } } = require('../libs');
const { commitAndSync, requireParent, MutationError } = require('./search-sync');

class AuthorshipService {
  constructor() {
  }

  async getAll(offset = 0, limit = 10, loadRelation = false, filter = {}, showTotal = false) {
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
          { model: Author, as: 'author' },
          { model: Article, as: 'article' },
        ];
        exclude = ['article_id', 'author_id'];
      }

      const query = {
        include, where: filter, attributes: { exclude },
      };
      const authorships = await Authorship.findAll({ ...query, offset, limit, order: [['article_id', 'asc'], ['id', 'asc']] });

      if (stringToBoolean(showTotal))
        return { data: authorships, total: await Authorship.count(query) };
      else
        return authorships;
    } catch (err) {
      debug('Error getAll');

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

      if (stringToBoolean(loadRelation)) {
        include = [{ model: Author, as: 'author' }, { model: Article, as: 'article' }];
      }

      return await Authorship.findByPk(id, { include });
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
      return await Authorship.findOne({ where });
    } catch (err) {
      debug(`Error getByField: ${fieldName}`);

      throw new Error(err, { cause: err });
    }
  }

  async create(fields) {
    if (!fields || !Object.keys(fields).length) return;

    return commitAndSync('authorships', async transaction => {
      const article_id = await requireParent(Article, fields.article_id, 'article_id', transaction);
      const author_id = await requireParent(Author, fields.author_id, 'author_id', transaction);

      if (await Authorship.findOne({ where: { article_id, author_id }, transaction })) {
        throw new MutationError(409, 'DUPLICATE_AUTHORSHIP', 'Author already linked to article.');
      }

      const record = await Authorship.create({ ...fields, article_id, author_id }, { transaction });

      return { record, id: record.id, articleIds: [article_id] };
    });
  }

  async delete(id) {
    if (!id) return;

    return commitAndSync('authorships', async transaction => {
      const record = await Authorship.findByPk(id, { transaction });

      if (!record) return { id, articleIds: [] };

      const articleId = record.article_id;
      await record.destroy({ transaction });

      return { id: record.id, articleIds: [articleId] };
    });
  }

  async update(id, fields) {
    if (!id || !fields || !Object.keys(fields).length) return;

    return commitAndSync('authorships', async transaction => {
      const record = await Authorship.findByPk(id, { transaction });

      if (!record) throw new MutationError(404, 'NOT_FOUND', 'Resource not found.');

      const oldArticleId = record.article_id;
      const article_id = await requireParent(Article, fields.article_id === undefined ? record.article_id : fields.article_id, 'article_id', transaction);
      const author_id = await requireParent(Author, fields.author_id === undefined ? record.author_id : fields.author_id, 'author_id', transaction);
      const existing = await Authorship.findOne({ where: { article_id, author_id }, transaction });

      if (existing && existing.id !== record.id) throw new MutationError(409, 'DUPLICATE_AUTHORSHIP', 'Author already linked to article.');

      await record.update({ ...fields, article_id, author_id }, { transaction });

      return { record, id: record.id, articleIds: [oldArticleId, article_id] };
    });
  }

}

module.exports = new AuthorshipService();
