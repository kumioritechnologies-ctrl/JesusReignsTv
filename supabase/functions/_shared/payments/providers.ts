// Provider registry. Only PayFast is implemented; see docs/PAYMENTS.md §9 for adding Yoco / Peach / PayPal.
import { payfastConfig } from './config.ts';
import { PayFastProvider } from './payfast.ts';
import type { PaymentProvider } from './provider.ts';

let payfast: PayFastProvider | null = null;

export function getProvider(id: string): PaymentProvider {
  if (id === 'payfast') {
    payfast ??= new PayFastProvider(payfastConfig());
    return payfast;
  }
  throw new Error(`Payment provider "${id}" is not implemented`);
}

/** The card provider used for new checkouts. */
export function checkoutProvider(): PaymentProvider {
  return getProvider(Deno.env.get('PAYMENT_PROVIDER')?.trim() || 'payfast');
}
