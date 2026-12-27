import type { NextFunction, Request, Response } from 'express';

/**
 * Turns away request bodies far larger or deeper than any form the API accepts,
 * before route validation sees them.
 *
 * Zod 3 notices that a list is longer than its `.max()` but still checks every
 * item in it, so a 1 MB body of ~333,000 empty objects in a 12-item field
 * produced ~666,000 validation issues, about a second of blocked server and
 * hundreds of megabytes per request. Lists nested inside lists without a limit
 * (a trip itinerary's days, each with activities) multiply that, so a limit per
 * list alone is not enough: the whole body has a value budget too.
 *
 * The limits sit well above the largest legitimate body (checked against every
 * schema in src/routes): the longest accepted list is 2,000 items (ticket
 * scanner offline sync, about 6,000 values in all), and real bodies nest a few
 * levels deep. The walk is iterative and stops at the first limit reached, so
 * its own cost is bounded whatever the body holds.
 */
export const BODY_LIMITS = {
  /** Longest list. Largest schema limit is 2,000. */
  maxArrayLength: 5_000,
  /** Most keys in one object. Real forms and free-form `details` hold dozens. */
  maxObjectKeys: 1_000,
  /** Deepest nesting. Real bodies are a few levels deep. */
  maxDepth: 32,
  /** Every value in the body counted once. Largest real body is about 6,000. */
  maxValues: 20_000,
} as const;

type Limit = keyof typeof BODY_LIMITS;

/** The first limit the value breaks, or null if it stays within all of them. */
export function bodyComplexityProblem(body: unknown, limits: typeof BODY_LIMITS = BODY_LIMITS): Limit | null {
  if (body === null || typeof body !== 'object') return null;
  const stack: Array<[unknown, number]> = [[body, 1]];
  let values = 1;
  while (stack.length) {
    const [value, depth] = stack.pop()!;
    if (value === null || typeof value !== 'object') continue;
    if (depth > limits.maxDepth) return 'maxDepth';
    let children: unknown[];
    if (Array.isArray(value)) {
      if (value.length > limits.maxArrayLength) return 'maxArrayLength';
      children = value;
    } else {
      // Plain objects from the JSON and form parsers: own enumerable keys only.
      const keys = Object.keys(value);
      if (keys.length > limits.maxObjectKeys) return 'maxObjectKeys';
      children = keys.map((key) => (value as Record<string, unknown>)[key]);
    }
    values += children.length;
    if (values > limits.maxValues) return 'maxValues';
    for (const child of children) if (child !== null && typeof child === 'object') stack.push([child, depth + 1]);
  }
  return null;
}

export function bodyComplexityGuard(req: Request, res: Response, next: NextFunction) {
  if (bodyComplexityProblem(req.body) === null) return next();
  // A small fixed answer: nothing from the body is echoed or logged.
  return res.status(413).json({
    error: { code: 'request_too_complex', message: 'This request holds more items than we accept. Please send less at once.' },
  });
}
