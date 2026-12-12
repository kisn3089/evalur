import bcrypt from 'bcryptjs';
import { BCRYPT_ROUNDS } from '../../config/constants.js';

export const hashPassword = (plain: string): Promise<string> => bcrypt.hash(plain, BCRYPT_ROUNDS);

let dummyHash: Promise<string> | undefined;

/**
 * 계정이 없을 때도 bcrypt 비교를 실행해, 응답 시간으로 계정 존재 여부를 알 수 없게 한다.
 * hash 가 null 이면 더미 해시와 비교하고 항상 false 를 돌려준다.
 */
export async function verifyPassword(plain: string, hash: string | null): Promise<boolean> {
  if (hash === null) {
    dummyHash ??= bcrypt.hash('timing-equalizer', BCRYPT_ROUNDS);
    await bcrypt.compare(plain, await dummyHash);
    return false;
  }
  return bcrypt.compare(plain, hash);
}
