// OpenSearch evaluates comma-separated patterns in order; first match wins.
// Only accept the concrete non-system index names and simple wildcard syntax
// understood here. Unknown policies are unsafe.
function deniesAutoCreation(value, name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name)) return false;

  if (value === false || value === 'false') return true;

  if (typeof value !== 'string' || value.trim().toLowerCase() === 'true' || value.length > 4096) return false;

  const rules = value.split(',').map(rule => rule.trim());

  if (!rules.every(rule => /^[+-]?[A-Za-z0-9_.*-]+$/.test(rule) && rule !== '+' && rule !== '-')) return false;

  // Match '*' without exponential regular-expression backtracking.
  function matches(pattern) {
    const parts = pattern.split('*');

    if (parts.length === 1) return pattern === name;

    const first = parts[0], last = parts[parts.length - 1];

    if (!name.startsWith(first) || !name.endsWith(last)) return false;

    let position = first.length;
    const end = name.length - last.length;

    for (const part of parts.slice(1, -1)) {
      const next = name.indexOf(part, position);

      if (next < 0 || next + part.length > end) return false;

      position = next + part.length;
    }

    return position <= end;
  }

  const first = rules.find(rule => matches(rule.replace(/^[+-]/, '')));

  return first === undefined || first.startsWith('-');
}

// Elasticsearch composable templates can override the cluster auto-create policy.
// Conservatively reserve a namespace without matching composable or legacy
// templates; do not mutate templates or assume missing permissions are safe.
function requireNoMatchingTemplates(body, legacy, name) {
  if (!Array.isArray(body?.index_templates) || !legacy || typeof legacy !== 'object' || Array.isArray(legacy)) {
    throw new Error('Invalid Elasticsearch template response');
  }

  const templates = [...body.index_templates.map(entry => entry?.index_template), ...Object.values(legacy)];

  for (const template of templates) {
    const patterns = template?.index_patterns;

    if (!Array.isArray(patterns) || !patterns.length || patterns.some(pattern =>
      typeof pattern !== 'string' || !/^[a-zA-Z0-9_.*-]+$/.test(pattern))) {
      throw new Error('Unrecognized Elasticsearch template patterns');
    }

    if (patterns.some(pattern => !deniesAutoCreation('+' + pattern, name))) {
      throw new Error('Elasticsearch search namespace matches an index template');
    }
  }
}

async function requireNoAutoCreation(client, name, options) {
  const { body } = await client.cluster.getSettings({ include_defaults: true, flat_settings: true }, options);
  const key = 'action.auto_create_index';
  const value = body?.transient?.[key] ?? body?.persistent?.[key] ?? body?.defaults?.[key];

  if (!deniesAutoCreation(value, name)) throw new Error('Search requires action.auto_create_index to deny automatic creation of the configured index');

  if (client.engine === 'elasticsearch') {
    const templates = await client.indices.getIndexTemplate({}, options);
    const legacy = await client.indices.getTemplate({}, options);
    requireNoMatchingTemplates(templates.body, legacy.body, name);
  }
}

module.exports = { requireNoAutoCreation };
