// Platform testers (User.isTester): a tester is an ordinary student member of
// every club he joins — courses, videos, his own plans and notes work as for
// anyone — but nobody in the club sees him, and he never buys or books.
//
// Visibility has one rule: every read that lists or counts *other people* of
// a club (rosters, attendance, analytics, leaderboards, feeds, pickers,
// recipients, AI data) ANDs `visibleMemberWhere` (models with a `user`
// relation) or `visibleUserWhere` (a `User` filter: `prisma.user.findMany`,
// or a relation with another name — `{ student: visibleUserWhere }`). Raw SQL
// joins "User" and adds `u."isTester" = false`. Reads about the caller
// himself (my groups, my progress, membership checks) never use it.
import type { Prisma, PrismaService } from '../../infrastructure/prisma'
import { TesterReadOnlyError } from '../errors/shared.errors'

export const visibleUserWhere = {
    isTester: false,
} as const satisfies Prisma.UserWhereInput

export const visibleMemberWhere = {
    user: visibleUserWhere,
} as const satisfies Prisma.WorkspaceMemberWhereInput

// Purchases and bookings (subscriptions, payments, class/PT bookings, event
// registrations, drop-ins, autopay): the handler calls this for the invoker
// before anything is written. Read from the DB so a bus or MCP caller is
// refused exactly like an HTTP one.
export const assertNotTester = async (
    prisma: Pick<PrismaService, 'user'>,
    userId: string,
): Promise<void> => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { isTester: true },
    })
    if (user?.isTester) {
        throw new TesterReadOnlyError()
    }
}
