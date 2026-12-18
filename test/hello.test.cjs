const { test } = require('node:test');
const assert = require('node:assert');
const { hello } = require('../scripts/hello.cjs');

test('hello', () => assert.equal(hello(), 'hello'));
