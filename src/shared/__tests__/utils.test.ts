import { describe, it, expect } from 'vitest';
import {
  generateUUID,
  generateShortId,
  sleep,
  deepClone,
  deepMerge,
  slugify,
  truncate,
  capitalize,
  shuffle,
  randomChoice,
  chunk,
  unique,
  groupBy,
  createDeferred,
  withTimeout,
  ok,
  err,
  isOk,
  isErr,
  tryCatch,
  now,
} from '../utils';
import { REGEX } from '../constants';

describe('Shared Utils', () => {
  describe('ID Generation', () => {
    it('generateUUID should return valid UUID v4', () => {
      const uuid = generateUUID();
      expect(REGEX.UUID.test(uuid)).toBe(true);
    });

    it('generateShortId should return 8-char string', () => {
      const id = generateShortId();
      expect(id).toHaveLength(8);
    });
  });

  describe('Time Utilities', () => {
    it('now should return current timestamp', () => {
      const before = Date.now();
      const result = now();
      const after = Date.now();
      expect(result).toBeGreaterThanOrEqual(before);
      expect(result).toBeLessThanOrEqual(after);
    });

    it('sleep should delay execution', async () => {
      const start = Date.now();
      await sleep(50);
      const elapsed = Date.now() - start;
      expect(elapsed).toBeGreaterThanOrEqual(40);
    });
  });

  describe('Object Utilities', () => {
    it('deepClone should create independent copy', () => {
      const original = { a: 1, b: { c: 2 } };
      const cloned = deepClone(original);
      cloned.b.c = 3;
      expect(original.b.c).toBe(2);
    });

    it('deepMerge should merge nested objects', () => {
      const target = { a: 1, b: { c: 2, d: 3 } };
      const source = { b: { c: 4, e: 5 }, f: 6 };
      const result = deepMerge(target, source);
      expect(result).toEqual({ a: 1, b: { c: 4, d: 3, e: 5 }, f: 6 });
    });
  });

  describe('String Utilities', () => {
    it('slugify should convert to slug', () => {
      expect(slugify('Hello World!')).toBe('hello-world');
      expect(slugify('  Test  String  ')).toBe('test-string');
    });

    it('truncate should limit string length', () => {
      expect(truncate('Hello World', 8)).toBe('Hello W…');
      expect(truncate('Hi', 10)).toBe('Hi');
    });

    it('capitalize should uppercase first letter', () => {
      expect(capitalize('hello')).toBe('Hello');
      expect(capitalize('')).toBe('');
    });
  });

  describe('Array Utilities', () => {
    it('shuffle should return same elements', () => {
      const arr = [1, 2, 3, 4, 5];
      const shuffled = shuffle(arr);
      expect(shuffled.sort()).toEqual(arr.sort());
    });

    it('randomChoice should return element from array', () => {
      const arr = ['a', 'b', 'c'];
      const choice = randomChoice(arr);
      expect(arr).toContain(choice);
    });

    it('chunk should split array', () => {
      expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    });

    it('unique should remove duplicates', () => {
      expect(unique([1, 2, 2, 3, 3, 3])).toEqual([1, 2, 3]);
    });

    it('groupBy should group by key', () => {
      const arr = [
        { type: 'a', v: 1 },
        { type: 'b', v: 2 },
        { type: 'a', v: 3 },
      ];
      const grouped = groupBy(arr, x => x.type);
      expect(grouped.a).toHaveLength(2);
      expect(grouped.b).toHaveLength(1);
    });
  });

  describe('Async Utilities', () => {
    it('createDeferred should create resolvable promise', async () => {
      const { promise, resolve } = createDeferred<number>();
      setTimeout(() => resolve(42), 10);
      const result = await promise;
      expect(result).toBe(42);
    });

    it('withTimeout should timeout', async () => {
      await expect(withTimeout(new Promise(() => {}), 50)).rejects.toThrow('Operation timed out');
    });

    it('tryCatch should return Result', async () => {
      const success = await tryCatch(Promise.resolve(42));
      expect(isOk(success)).toBe(true);
      if (isOk(success)) expect(success.value).toBe(42);

      const failure = await tryCatch(Promise.reject(new Error('fail')));
      expect(isErr(failure)).toBe(true);
    });
  });

  describe('Result Type', () => {
    it('ok should create success result', () => {
      const result = ok(42);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) expect(result.value).toBe(42);
    });

    it('err should create error result', () => {
      const result = err(new Error('fail'));
      expect(isErr(result)).toBe(true);
      if (isErr(result)) expect(result.error.message).toBe('fail');
    });
  });
});
