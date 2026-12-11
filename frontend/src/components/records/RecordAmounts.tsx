import type { RecordItem } from '@/__shared__/types/models'
import { Amount } from '@/components/data/Amount'
import { cn } from '@/__shared__/utils/cn'

/**
 * The amount block of one record.
 *
 * A transfer moves money twice — out of one account and into another — so it
 * shows both figures: the debit where every record shows its amount (negative,
 * red) and the credited sum next to it in green. For a cross-currency transfer
 * the credit is in the destination account's currency.
 *
 * A subscription priced in a currency other than its account's keeps that
 * original figure here too, muted and small: it explains the conversion without
 * competing with the amount that actually left the account.
 */
export function RecordAmounts({
  item,
  size = 'sm',
  className,
}: {
  item: RecordItem
  size?: 'xs' | 'sm' | 'md'
  className?: string
}) {
  /* What arrived. A same-currency transfer credits exactly what it debited, so
     the debit doubles as the credit; a cross-currency one carries its own figure
     (the server resolves and stores it). Without that figure the credit is
     unknown — printing the debited number under the destination currency is how
     "100 $ = 100 ₽" appeared. */
  const credit =
    item.type !== 'transfer'
      ? null
      : (item.transferAmount ??
        (item.transferCurrency && item.transferCurrency !== item.currency ? null : Math.abs(item.amount)))

  const original =
    item.serviceSubAmount != null &&
    item.serviceSubCurrency &&
    item.serviceSubCurrency !== item.currency && (
      <Amount
        value={item.serviceSubAmount}
        currency={item.serviceSubCurrency}
        size="xs"
        tone="neutral"
        className="opacity-50"
      />
    )

  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-0.5', className)}>
      {original}
      {item.type === 'transfer' ? (
        <>
          <Amount value={item.amount} currency={item.currency} size={size} />
          {credit !== null && (
            <Amount
              value={credit}
              currency={item.transferCurrency ?? item.currency}
              size={size}
              tone="positive"
              signed
            />
          )}
        </>
      ) : (
        <Amount value={item.amount} currency={item.currency} size={size} />
      )}
    </div>
  )
}
