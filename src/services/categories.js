const debug = require('debug')('elasticsearch-articles-api-nodejs:Services->categories');
const { models: { Category, ArticleCategory } } = require('../models');
const { helper: { stringToBoolean } } = require('../libs');
const { commitAndSync, createUnlinked, MutationError } = require('./search-sync');

class CategoryService {
  constructor() {
  }

  async getAll(offset = 0, limit = 10, filter = {}, showTotal = false) {
    offset = parseInt(offset) || 0;
    if (isNaN(offset) || offset < 1)
      offset = 0;

    limit = parseInt(limit) || 0;

    if (isNaN(limit) || limit < 1 || limit > 50)
      limit = 10;

    try {
      const query = {
        where: filter
      };
      const categories = await Category.findAll({ ...query, offset, limit, order: [['title', 'asc'], ['id', 'asc']] });

      if (stringToBoolean(showTotal))
        return { data: categories, total: await Category.count(query) };
      else
        return categories;
    } catch (err) {
      debug('Error getAll');

      throw new Error(err, { cause: err });
    }
  }

  async getById(id) {
    if (!id) {
      debug('Please provide id.');

      return;
    }

    try {
      return await Category.findByPk(id);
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
      return await Category.findOne({ where });
    } catch (err) {
      debug(`Error getByField: ${fieldName}`);

      throw new Error(err, { cause: err });
    }
  }

  async create(fields) {
    if (!fields) {
      debug('Category object is empty.');

      return;
    } else if (typeof fields === 'object' && Object.keys(fields).length === 0) {
      debug('Nothing to create.');

      return;
    } else if (!fields.title) {
      debug('Title is blank!');

      return;
    }

    try {
      return await createUnlinked('categories', Category, fields);
    } catch (error) {
      debug('Error create');

      if (error instanceof MutationError) throw error;

      if ((error.name === 'SequelizeValidationError') && error.errors) {
        const errorMessage = error.errors.map(validationError => validationError.message).join('\n');

        throw new Error(errorMessage, { cause: error });
      } else
        throw new Error(error.message, { cause: error });
    }
  }

  async delete(id) {
    if (!id) return;

    return commitAndSync('categories', async transaction => {
      const record = await Category.findByPk(id, { transaction });

      if (!record) return { id, articleIds: [] };

      const articles = await record.getArticles({ transaction });
      await ArticleCategory.destroy({ where: { category_id: id }, transaction });
      await record.destroy({ transaction });

      return { record, id: record.id, articleIds: articles.map(article => article.id) };
    });
  }

  async update(id, fields) {
    if (!id || !fields || !fields.title) return;

    return commitAndSync('categories', async transaction => {
      const record = await Category.findByPk(id, { transaction });

      if (!record) throw new MutationError(404, 'NOT_FOUND', 'Resource not found.');

      const articles = await record.getArticles({ transaction });
      await record.update(fields, { transaction });

      return { record, id: record.id, articleIds: articles.map(article => article.id) };
    });
  }

}

module.exports = new CategoryService();
