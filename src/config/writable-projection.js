const settings = require('./article-search-index.json');

// Only for an independently authorized, isolated writable target.
function writableProjectionSettings() {
  const result = structuredClone(settings);
  result.mappings.properties.projection_hash = { type: 'keyword', doc_values: true };

  return result;
}

module.exports = { writableProjectionSettings };
