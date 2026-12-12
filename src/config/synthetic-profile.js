// Select whole ten-scenario topic groups from each of the 50 categories.
// IDs and values remain those of the canonical generator.
function syntheticProfile(articlesPerCategory = 100) {
  if (!Number.isInteger(articlesPerCategory) || articlesPerCategory < 10 ||
      articlesPerCategory > 100 || articlesPerCategory % 10 !== 0) {
    throw new Error('Articles per category must be a multiple of ten from 10 to 100');
  }

  const articles = 50 * articlesPerCategory;

  return {
    includesArticle: id => (id - 1) % 100 < articlesPerCategory,
    counts: { articles, authors: 500, categories: 50, comments: articles * 4,
      authorships: articles * 7 / 5, articles_categories: articles * 2, search_pending_articles: 0 }
  };
}

module.exports = { syntheticProfile };
