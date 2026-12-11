const debug = require('debug')('elasticsearch-articles-api-nodejs:Services->articles');
const { models: { Article, Authorship, Author, Category, ArticleCategory, Comment } } = require('../models');
const { helper: { stringToBoolean } } = require('../libs');
const { commitAndSync, MutationError } = require('./search-sync');
const { Op } = require('sequelize');

async function validateRelations(authors, categories, transaction) {
  for (const [model, values] of [[Author, authors], [Category, categories]]) {
    const ids = [...new Set(values.map(Number))];

    if (ids.some(id => !Number.isSafeInteger(id) || id < 1) ||
        (ids.length && await model.count({ where: { id: ids }, transaction }) !== ids.length)) {
      throw new MutationError(400, 'INVALID_PARENT', 'Invalid article relation.');
    }
  }
}

class ArticleService {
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

      if (stringToBoolean(loadRelation)) {
        include = [{
          model: Author, through: { attributes: [] },
        }, {
          model: Category, through: { attributes: [] },
        }, { model: Comment, as: "comments" }];
      }

      const query = {
        include, where: filter
      };
      const articles = await Article.findAll({ ...query, offset, limit, order: [['title', 'asc'], ['id', 'asc']] });

      if (stringToBoolean(showTotal))
        return { data: articles, total: await Article.count({ ...query, distinct: true, col: "id" }) };
      else
        return articles;
    } catch (err) {
      debug('Error getAll');

      throw new Error(err, { cause: err });
    }
  }

  async getAllByCategory(id, offset = 0, limit = 10, title = '', loadRelation = false, showTotal = false) {
    offset = parseInt(offset) || 0;

    if (isNaN(offset) || offset < 1)
      offset = 0;

    limit = parseInt(limit) || 0;

    if (isNaN(limit) || limit < 1 || limit > 50)
      limit = 10;

    try {
      var include = null;

      if (stringToBoolean(loadRelation)) {
        include = [{
          model: Author,
          through: { attributes: [] }
        }, {
          model: Category, attributes: [], where: { id }
        }];
      } else {
        include = [{
          model: ArticleCategory,
          as: 'articles_categories',
          where: { category_id: id },
          attributes: [],
        }];
      }

      var where = null;

      if (title)
        where = { title: { [Op.substring]: title } };

      const query = {
        include, where
      };
      const articles = await Article.findAll({ ...query, offset, limit, order: [['title', 'asc'], ['id', 'asc']] });

      if (stringToBoolean(showTotal))
        return { data: articles, total: await Article.count({ ...query, distinct: true, col: "id" }) };
      else
        return articles;
    } catch (err) {
      debug('Error getAllByCategory');

      throw new Error(err, { cause: err });
    }
  }

  async getAllByAuthor(id, offset = 0, limit = 10, title = '', loadRelation = false, showTotal = false) {
    offset = parseInt(offset) || 0;

    if (isNaN(offset) || offset < 1)
      offset = 0;

    limit = parseInt(limit) || 0;

    if (isNaN(limit) || limit < 1 || limit > 50)
      limit = 10;

    try {
      var include = null;

      if (stringToBoolean(loadRelation)) {
        include = [{
          model: Category,
          through: { attributes: [] }
        }, {
          model: Author, attributes: [], where: { id }
        }];
      } else {
        include = [{
          model: Authorship,
          as: 'authorships',
          attributes: [],
          where: { author_id: id },
        }];
      }

      var where = null;

      if (title)
        where = { title: { [Op.substring]: title } };

      const query = {
        include, where
      };
      const articles = await Article.findAll({ ...query, offset, limit, order: [['title', 'asc'], ['id', 'asc']] });

      if (stringToBoolean(showTotal))
        return { data: articles, total: await Article.count({ ...query, distinct: true, col: "id" }) };
      else
        return articles;
    } catch (err) {
      debug('Error getAllByAuthor');

      throw new Error(err, { cause: err });
    }
  }

  async getById(id, loadRelation = false) {
    if (!id) {
      debug('Please provide id.');

      return;
    }

    var include = [
      { as: 'authorships', model: Authorship, attributes: ['author_id'] },
      { as: "articles_categories", model: ArticleCategory, attributes: ['category_id'] },
    ];

    const is_load = stringToBoolean(loadRelation);

    if (is_load) {
      include = [{
        model: Author, through: { attributes: [] },
      }, {
        model: Category, through: { attributes: [] },
      }, { as: "comments", model: Comment }];
    }

    try {
      var record = await Article.findByPk(id, {
        include
      });

      if (record) {
        record = record.dataValues;
      }

      if (!record) return record;

      if (!is_load) {
        record.authors = record.authorships.map(authorship => authorship.dataValues);
        delete record.authorships;
        record.categories = record.articles_categories;
        delete record.articles_categories;
      }

      return record;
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
      return await Article.findOne({ where });
    } catch (err) {
      debug(`Error getByField: ${fieldName}`);

      throw new Error(err, { cause: err });
    }
  }

  async create(fields) {
    if (!fields) {
      debug('Article object is empty.');

      return;
    } else if (typeof fields === 'object' && Object.keys(fields).length === 0) {
      debug('Nothing to create.');

      return;
    } else if (!fields.title) {
      debug('Title is blank!');

      return;
    }

    var { categories = [], authors = [] } = fields;

    if (categories.length > 0) {
      categories = categories.map(category => {
        if (typeof category === 'object') return category['category_id'] || category['id'];
        else return category;
      }).filter(categoryId => categoryId);
    }

    if (authors.length > 0) {
      authors = authors.map(author => {
        if (typeof author === 'object') return author['author_id'] || author['id'];
        else return author;
      }).filter(authorId => authorId);
    }

    delete fields.categories;
    delete fields.authors;

    return commitAndSync('articles', async transaction => {
      const article = await Article.create(fields, { transaction });
      await validateRelations(authors, categories, transaction);
      await article.setCategories(categories, { transaction });
      await article.setAuthors(authors, { transaction });

      return { record: article, id: article.id, articleIds: [article.id] };
    });
  }

  async delete(id) {
    if (!id) return;

    return commitAndSync('articles', async transaction => {
      await ArticleCategory.destroy({ where: { article_id: id }, transaction });
      await Authorship.destroy({ where: { article_id: id }, transaction });
      await Comment.destroy({ where: { article_id: id }, transaction });
      await Article.destroy({ where: { id }, transaction });

      return { id, articleIds: [id] };
    });
  }

  async update(id, fields) {
    if (!id) {
      debug('Article id is empty.');

      return;
    }

    if (!fields) {
      debug('Nothing changed.');

      return;
    } else if (typeof fields === 'object' && Object.keys(fields).length === 0) {
      debug('Nothing changed.');

      return;
    } else if (!fields.title) {
      debug('Title is blank!');

      return;
    }

    var { categories = [], authors = [] } = fields;

    if (categories.length > 0) {
      categories = categories.map(category => {
        if (typeof category === 'object') return category['category_id'] || category['id'];
        else return category;
      }).filter(categoryId => categoryId);
    }

    if (authors.length > 0) {
      authors = authors.map(author => {
        if (typeof author === 'object') return author['author_id'] || author['id'];
        else return author;
      }).filter(authorId => authorId);
    }

    delete fields.categories;
    delete fields.authors;

    return commitAndSync('articles', async transaction => {
      const record = await Article.findByPk(id, { transaction });

      if (!record) throw new MutationError(404, 'NOT_FOUND', 'Resource not found.');

      await validateRelations(authors, categories, transaction);
      await record.update(fields, { transaction });
      await record.setCategories(categories, { transaction });
      await record.setAuthors(authors, { transaction });

      return { record, id: record.id, articleIds: [record.id] };
    });
  }

}

module.exports = new ArticleService();
