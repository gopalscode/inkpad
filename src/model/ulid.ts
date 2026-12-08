const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

let lastTime = -1;
const lastRandom = new Uint8Array(16); // 16 base32 digits, each 0..31

/** Monotonic ULID: 10 chars of time, 16 chars of randomness incremented within the same millisecond. */
export function ulid(now: number = Date.now()): string {
  if (now === lastTime) {
    // increment the random part as a base32 number
    for (let i = 15; i >= 0; i--) {
      if (lastRandom[i]! < 31) {
        lastRandom[i]!++;
        break;
      }
      lastRandom[i] = 0;
    }
  } else {
    lastTime = now;
    crypto.getRandomValues(lastRandom);
    for (let i = 0; i < 16; i++) lastRandom[i]! &= 31;
    lastRandom[0]! &= 15; // leave headroom so increments never overflow in practice
  }
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  let rand = '';
  for (let i = 0; i < 16; i++) rand += ALPHABET[lastRandom[i]!];
  return time + rand;
}
