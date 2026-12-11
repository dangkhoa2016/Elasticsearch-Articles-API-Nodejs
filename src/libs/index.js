
const helper = require('./helper');

const { client, indexName } = require('./elasticsearch');

module.exports = {
  helper, elasticsearch: { client, indexName }
};
