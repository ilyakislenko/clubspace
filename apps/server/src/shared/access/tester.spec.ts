import { TesterReadOnlyError } from '../errors/shared.errors'
import { assertNotTester, visibleMemberWhere, visibleUserWhere } from './tester'

const prismaWith = (row: { isTester: boolean } | null) => ({
    user: { findUnique: jest.fn().mockResolvedValue(row) },
})

describe('tester visibility filters', () => {
    it('hide testers through the user relation', () => {
        expect(visibleUserWhere).toEqual({ isTester: false })
        expect(visibleMemberWhere).toEqual({ user: { isTester: false } })
    })
})

describe('assertNotTester', () => {
    it('refuses a tester with TESTER_READ_ONLY', async () => {
        const prisma = prismaWith({ isTester: true })
        const err = await assertNotTester(prisma as never, 'u1').catch((e) => e)
        expect(err).toBeInstanceOf(TesterReadOnlyError)
        expect(err.code).toBe('TESTER_READ_ONLY')
        expect(err.statusCode).toBe(403)
        expect(prisma.user.findUnique).toHaveBeenCalledWith({
            where: { id: 'u1' },
            select: { isTester: true },
        })
    })

    it('lets an ordinary account through', async () => {
        await expect(
            assertNotTester(prismaWith({ isTester: false }) as never, 'u1'),
        ).resolves.toBeUndefined()
    })

    it('lets an unknown id through (the handler reports it itself)', async () => {
        await expect(assertNotTester(prismaWith(null) as never, 'u1')).resolves.toBeUndefined()
    })
})
