const router = require('express').Router();
const { searchArticles, SearchError } = require('../../services/article-search');

router.get('/articles', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  try {
    res.json(await searchArticles(req.query));
  } catch (error) {
    if (error instanceof SearchError) {
      return res.status(error.status).json({ code: error.code, error: error.message });
    }

    throw error;
  }
});
module.exports = router;
