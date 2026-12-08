import { describe, expect, it } from 'vitest';
import {
  applyPoint,
  compose,
  IDENTITY,
  invertMatrix,
  rotateAbout,
  scaleAbout,
  translate,
} from '../../src/model/matrix';

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe('matrix', () => {
  it('translate, scale about a point and rotate about a point move points as expected', () => {
    close(applyPoint(translate(5, -3), 1, 1), [6, -2]);
    close(applyPoint(scaleAbout(2, 2, 10, 10), 20, 10), [30, 10]);
    close(applyPoint(rotateAbout(Math.PI / 2, 0, 0), 1, 0), [0, 1]);
  });

  it('compose(a, b) applies b first, then a', () => {
    const m = compose(translate(10, 0), scaleAbout(2, 2, 0, 0));
    close(applyPoint(m, 1, 1), [12, 2]);
  });

  it('a matrix composed with its inverse is the identity', () => {
    const m = compose(rotateAbout(0.7, 3, 4), compose(scaleAbout(1.5, 0.5, 2, 2), translate(7, 9)));
    close(compose(m, invertMatrix(m)), IDENTITY);
  });
});
