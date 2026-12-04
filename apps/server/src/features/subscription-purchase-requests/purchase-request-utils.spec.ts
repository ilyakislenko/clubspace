import {
    closePurchaseRequestData,
    purchaseRequestedMessage,
    visiblePurchaseRequest,
} from './purchase-request-utils'

const DAY = 24 * 3600 * 1000
const now = new Date('2026-12-04T12:00:00Z')

describe('visiblePurchaseRequest', () => {
    it('shows a pending request', () => {
        const r = { status: 'PENDING', decidedAt: null }
        expect(visiblePurchaseRequest(r, now)).toBe(r)
    })

    it('shows a decline for a week, then hides it', () => {
        const fresh = { status: 'DECLINED', decidedAt: new Date(now.getTime() - 6 * DAY) }
        const old = { status: 'DECLINED', decidedAt: new Date(now.getTime() - 8 * DAY) }
        expect(visiblePurchaseRequest(fresh, now)).toBe(fresh)
        expect(visiblePurchaseRequest(old, now)).toBeNull()
    })

    it('hides approved and cancelled requests and nothing at all', () => {
        expect(visiblePurchaseRequest({ status: 'APPROVED', decidedAt: now }, now)).toBeNull()
        expect(visiblePurchaseRequest({ status: 'CANCELLED', decidedAt: null }, now)).toBeNull()
        expect(visiblePurchaseRequest(null, now)).toBeNull()
    })
})

describe('closePurchaseRequestData', () => {
    it('always frees the one-pending slot', () => {
        expect(closePurchaseRequestData('DECLINED', { decisionComment: 'нет' })).toEqual({
            status: 'DECLINED',
            pendingUserId: null,
            decisionComment: 'нет',
        })
    })
})

describe('purchaseRequestedMessage', () => {
    it('names the member, the tariff and the price, with the note when given', () => {
        const base = { memberName: 'Лев', planName: 'Безлимит 30 дней', price: 5500, currency: 'RUB' }
        expect(purchaseRequestedMessage({ ...base, comment: null })).toBe(
            'Лев хочет купить «Безлимит 30 дней» · 5 500 ₽',
        )
        expect(purchaseRequestedMessage({ ...base, comment: 'в среду' })).toBe(
            'Лев хочет купить «Безлимит 30 дней» · 5 500 ₽ · в среду',
        )
    })
})
