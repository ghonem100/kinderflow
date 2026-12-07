// Domain importing only its own module: allowed.
import { Money } from '../../../shared-kernel/money.ts';

export class Invoice {
  total: Money = 0;
}
