// Runs the code steps straight out of the workflow files, so what is tested is what n8n runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

const folder = join(__dirname, '..', 'workflows');
const load = (file) => JSON.parse(readFileSync(join(folder, file), 'utf8'));

function run(file, node, input, others = {}) {
  const { jsCode } = load(file).nodes.find((n) => n.name === node).parameters;
  const items = (rows) => ({ first: () => ({ json: rows[0] }), all: () => rows.map((json) => ({ json })), isExecuted: true });
  const $ = (name) => (name in others ? items([others[name]].flat()) : { isExecuted: false });

  return new Function('$input', '$', jsCode)(items([input].flat()), $)[0].json;
}

const ai = { intent: 'tenant', confidence: 0.9, summary: 'Wants a home.', budget: null, bedrooms: null, city: null, timeframe: 'unknown', urgent: false };
const check = (message, output) => run('qualify-message.json', 'Check the facts', { output }, { 'Message in': { message } });

const listings = [
  { reference: 'NG-1', title: 'A', city: 'Austin', bedrooms: 2, rent: 1795 },
  { reference: 'NG-2', title: 'B', city: 'Austin', bedrooms: 2, rent: 1990 },
  { reference: 'NG-3', title: 'C', city: 'Austin', bedrooms: 3, rent: 1700 },
  { reference: 'NG-4', title: 'D', city: 'Round Rock', bedrooms: 2, rent: 1500 },
];
const score = (facts, phone = '', rows = listings) => run('lead-intake.json', 'Match and score', rows, {
  'Clean up': { name: 'Maya', email: 'maya@example.com', phone, message: 'Hi' },
  'Qualify message': { ...ai, ...facts },
});

const review = (body, lead = {}, others = {}) => run('lead-intake.json', 'Prepare the review', body === null ? {} : { output: { subject: 'Hello', body } }, {
  'Match and score': { ...score({ budget: 1800, bedrooms: 2, city: 'Austin' }), ...lead },
  'Create deal': { id: '7' },
  ...others,
});

test('facts the sender never wrote are dropped', () => {
  const facts = check('Need a place, up to 2.2k', { ...ai, budget: 2200, city: 'Austin' });
  assert.equal(facts.budget, 2200);
  assert.equal(facts.city, null);
  assert.equal(check('Need a cheap place', { ...ai, budget: 900 }).budget, null);
});

test('an emergency counts even if the model misses it or fails', () => {
  assert.equal(check('I smell gas in the kitchen', { ...ai, intent: 'maintenance' }).urgent, true);
  assert.equal(check('The smoke detector battery is low', { ...ai, intent: 'maintenance' }).urgent, false);

  const failed = check('Burst pipe!', undefined);
  assert.equal(failed.urgent, true);
  assert.equal(failed.ai_ok, false);
  assert.equal(score(failed).needs_person, true);
});

test('listings match on city, size and up to 10% over budget', () => {
  const lead = score({ budget: 1800, bedrooms: 2, city: 'austin', timeframe: 'immediate' }, '512');
  assert.deepEqual(lead.matches.map((m) => m.reference), ['NG-1', 'NG-3']);
  assert.equal(lead.score, 100);
  assert.equal(lead.priority, 'hot');
});

test('a lead without criteria matches nothing, and an empty table is fine', () => {
  assert.deepEqual(score({}).matches, []);
  assert.deepEqual(score({ budget: 1800 }, '', [{}]).matches, []);
});

test('unsure and off-topic messages go to a person', () => {
  assert.equal(score({ confidence: 0.4 }).needs_person, true);
  assert.equal(score({ intent: 'other' }).needs_person, true);
  assert.equal(score({ intent: 'maintenance' }).needs_person, false);
});

test('the reviewer is warned about invented prices and listings', () => {
  assert.deepEqual(review('NG-1 is $1,795 a month.').warnings, []);
  assert.match(review('It is $1,500 a month.').warnings[0], /price/);
  assert.match(review('Try NG-9.').warnings[0], /not matched/);
});

test('a failed draft or HubSpot sync is shown, not hidden', () => {
  assert.match(review(null).warnings[0], /could not draft/);
  assert.match(review('Hi', {}, { 'Create deal': { error: 'down' } }).warnings[0], /HubSpot/);
  assert.deepEqual(review('Hi', { intent: 'maintenance' }).warnings, []);
});

test('public text cannot ping the Slack channel', () => {
  const { text } = review('Hi <!here>', { message: '<!channel> <https://evil.example|click>' });
  assert.doesNotMatch(text, /[<>]/);
});

test('workflow files are connected and hold no secrets', () => {
  for (const file of readdirSync(folder)) {
    const { nodes, connections, pinData } = load(file);
    const names = new Set(nodes.map((n) => n.name));
    const targets = Object.values(connections).flatMap((c) => Object.values(c).flat(2).map((t) => t.node));

    assert.equal(names.size, nodes.length, `${file} has two nodes with one name`);
    for (const name of [...Object.keys(connections), ...targets]) assert.ok(names.has(name), `${file}: ${name}`);
    for (const [, name] of JSON.stringify(nodes).matchAll(/\$\('([^']+)'\)/g)) assert.ok(names.has(name), `${file} refers to ${name}`);
    assert.deepEqual(pinData, {});
    assert.doesNotMatch(JSON.stringify(nodes), /xox[bp]-|pat-|AIza/);
  }
});
