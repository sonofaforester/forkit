import assert from 'node:assert/strict';
import test from 'node:test';
import { resumeSignIn, signInReturn } from '../src/lib/domain/auth-return.ts';

test('sign-in returns only to Fork It and keeps valid household and share tokens', () => {
  const join = '0'.repeat(64);
  const share = 'a'.repeat(64);
  assert.equal(signInReturn(join, share), `/?join=${join}&share=${share}`);
  assert.equal(resumeSignIn(signInReturn(join, share), 'canceled'), `/?join=${join}&share=${share}&auth_result=canceled`);
  assert.equal(resumeSignIn('https://example.test/?share=wrong&next=//example.test', 'failed'), '/?auth_result=failed');
  assert.equal(signInReturn(`//example.test/${join}`, { arbitrary: share }), '/');
});
