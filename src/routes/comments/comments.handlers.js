const { CommentService } = require('../../services');
const debug = require('debug')('elasticsearch-articles-api-nodejs:Routes->comments.handlers');

const getHandler = async (req, res) => {
  var { skip = 0, take = 10, loadRelation = false, showTotal = false } = req.query;

  try {
    res.json(await CommentService.getAll(skip, take, loadRelation, null, showTotal));
  } catch (err) {
    debug('Error getHandler');

    throw err;
  }
};

const getOneHandler = async (req, res) => {
  const { id } = req.params;
  var { loadRelation = false } = req.query;

  try {
    const record = await CommentService.getById(id, loadRelation);

    if (!record) return res.status(404).json({ code: 'NOT_FOUND', error: 'Resource not found.' });

    res.json(record);
  } catch (err) {
    debug('Error getOneHandler');

    throw err;
  }
};

const postHandler = async (req, res) => {
  const { article_id, body, user, user_location, stars, pick } = req.body;

  try {
    res.json(await CommentService.create({ article_id, body, user, user_location, stars, pick }));
  } catch (err) {
    debug('Error postHandler');

    throw err;
  }
};

const update = async function (req, res, next) {
  const { id } = req.params;
  const { article_id, body, user, user_location, stars, pick } = req.body;

  try {
    res.json(await CommentService.update(id, { article_id, body, user, user_location, stars, pick }));
  } catch (err) {
    debug('Error update');
    next(err);
  }
};

const putOneHandler = async (req, res, next) => {
  return await update(req, res, next);
};

const patchOneHandler = async (req, res, next) => {
  return await update(req, res, next);
};

const deleteOneHandler = async (req, res) => {
  const { id } = req.params;

  try {
    await CommentService.delete(id);
    res.json({ msg: `Comment with id: [${id}] has been deleted.` });
  } catch (err) {
    debug('Error deleteOneHandler');

    throw err;
  }
};

module.exports = {
  getHandler,
  postHandler,

  getOneHandler,
  deleteOneHandler,
  patchOneHandler,
  putOneHandler,
}