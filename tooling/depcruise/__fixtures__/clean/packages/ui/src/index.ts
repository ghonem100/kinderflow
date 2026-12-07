// A package importing another package: allowed.
import { roundHalfEven } from '../../shared/src/index.ts';

export const price = roundHalfEven(1.5);
