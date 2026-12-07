// Cross-module import through the public index.ts: allowed.
import { issueInvoice } from '../../billing/index.ts';

export const checkOut = () => issueInvoice();
