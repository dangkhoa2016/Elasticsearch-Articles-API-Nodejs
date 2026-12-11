const { searchConfiguration } = require('../config/search-connection');
const { createSearchClient } = require('./search-client');

const configuration = searchConfiguration(process.env);
const { indexName } = configuration;
const client = createSearchClient(configuration, { readOnly: process.env.CONTENT_DEMO_READ_ONLY === '1' });

module.exports = { indexName, client, searchConfiguration };
