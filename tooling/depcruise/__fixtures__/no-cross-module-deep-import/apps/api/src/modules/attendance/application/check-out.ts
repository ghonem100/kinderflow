// VIOLATION: reaches past billing's index.ts into its domain layer.
import { Invoice } from '../../billing/domain/invoice.ts';

export const checkOut = () => new Invoice();
