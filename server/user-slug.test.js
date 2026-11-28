import assert from 'node:assert/strict';
import test from 'node:test';
import { createUserWithUniqueSlug } from './user-slug.js';

function userStore(initial = []) {
  const users = new Map(initial.map(user => [user.slug, user]));
  let collisions = 0;
  return {
    users,
    get collisions() { return collisions; },
    async exists({ slug }) { return users.has(slug); },
    async create(user) {
      if (users.has(user.slug)) {
        collisions += 1;
        throw Object.assign(new Error('Duplicate slug'), { code: 11000, keyPattern: { slug: 1 } });
      }
      users.set(user.slug, user);
      return user;
    },
  };
}

test('keeps existing URLs and assigns the next available URL to another Alice', async () => {
  const original = { email: 'first@example.com', slug: 'alice' };
  const User = userStore([original, { email: 'second@example.com', slug: 'alice-2' }]);
  const created = await createUserWithUniqueSlug(User, { email: 'third@example.com', slug: 'alice' });
  assert.equal(created.slug, 'alice-3');
  assert.equal(User.users.get('alice'), original);
});

test('simultaneous requests get distinct URLs even after an availability-check race', async () => {
  const User = userStore();
  const users = await Promise.all(['one', 'two', 'three'].map(name =>
    createUserWithUniqueSlug(User, { email: `${name}@example.com`, slug: 'bob' })));
  assert.deepEqual(users.map(user => user.slug).sort(), ['bob', 'bob-2', 'bob-3']);
  assert.ok(User.collisions > 0);
  for (const user of users) assert.equal(User.users.get(user.slug).email, user.email);
});

test('numbered URLs stay within 40 characters when the suffix grows', async () => {
  const base = 'a'.repeat(40);
  const taken = [base, ...Array.from({ length: 8 }, (_, i) => `${base.slice(0, 38)}-${i + 2}`)];
  const User = userStore(taken.map(slug => ({ slug })));
  const created = await createUserWithUniqueSlug(User, { slug: base });
  assert.equal(created.slug, `${base.slice(0, 37)}-10`);
  assert.equal(created.slug.length, 40);
});

test('does not retry duplicate emails or unrelated database failures', async () => {
  for (const error of [
    Object.assign(new Error('Duplicate email'), { code: 11000, keyPattern: { email: 1 } }),
    new Error('Database unavailable'),
  ]) {
    let attempts = 0;
    const User = {
      async exists() { return false; },
      async create() { attempts += 1; throw error; },
    };
    await assert.rejects(createUserWithUniqueSlug(User, { slug: 'alice' }), actual => actual === error);
    assert.equal(attempts, 1);
  }
});
