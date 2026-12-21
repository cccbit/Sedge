const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

let lastTime = 0;
let lastRandom: number[] = [];

function encodeTime(now: number, len = 10): string {
  let mod: number;
  let str = '';
  let t = now;
  for (let i = len; i > 0; i -= 1) {
    mod = t % 32;
    str = CROCKFORD[mod]! + str;
    t = Math.floor((t - mod) / 32);
  }
  return str;
}

function randomValues(len = 16): number[] {
  const arr = new Array<number>(len);
  for (let i = 0; i < len; i += 1) {
    arr[i] = Math.floor(Math.random() * 32);
  }
  return arr;
}

/**
 * 单调递增 ULID 生成器（26 位 Crockford Base32，按时间有序且全局唯一）。
 * 用于为数据库记录（recordId）、列（columnId）、选项（optionId）与视图（viewId）提供不可变稳定标识。
 */
export function createUlid(prefix?: string): string {
  const now = Date.now();
  if (now === lastTime && lastRandom.length === 16) {
    // 同一毫秒内单调加 1
    for (let i = 15; i >= 0; i -= 1) {
      if (lastRandom[i]! < 31) {
        lastRandom[i] = lastRandom[i]! + 1;
        break;
      }
      lastRandom[i] = 0;
    }
  } else {
    lastTime = now;
    lastRandom = randomValues(16);
  }

  const randStr = lastRandom.map((v) => CROCKFORD[v]!).join('');
  const id = `${encodeTime(now, 10)}${randStr}`;
  return prefix ? `${prefix}_${id}` : id;
}
