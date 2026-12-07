// Same-module deep import: allowed.
import { Invoice } from '../domain/invoice.ts';

export const issueInvoice = (): Invoice => new Invoice();
