// Platform testers (User.isTester): a tester is an ordinary student member of
// every club he joins — courses, videos, his own plans and notes work as for
// anyone — but nobody in the club sees him, and he never buys or books.
//
// Visibility has one rule: every read that lists or counts *other people* of
// a club (rosters, attendance, analytics, leaderboards, feeds, pickers,
// recipients, AI data) ANDs `visibleMemberWhere` (models with a `user`
// relation) or `visibleUserWhere` (a `User` filter: `prisma.user.findMany`,
// or a relation with another name — `{ student: visibleUserWhere }`). Raw SQL
// that already joins "User" adds `u."isTester" = false`; a bulk scan that
// doesn't (history rebuilds) never adds the join — it excludes
// `loadClubTesterIds` by id instead. Reads about the caller
// himself (my groups, my progress, membership checks) never use it.
import type { Prisma, PrismaService } from '../../infrastructure/prisma'
import { TesterReadOnlyError } from '../errors/shared.errors'

export const visibleUserWhere = {
    isTester: false,
} as const satisfies Prisma.UserWhereInput

export const visibleMemberWhere = {
    user: visibleUserWhere,
} as const satisfies Prisma.WorkspaceMemberWhereInput

// Bulk builds over a club's whole history (the analytics snapshot): there a
// relation filter on User joins one more table into a large scan, and a plan
// made on stale statistics (a club rebuilt seconds ago, as the demo reset
// does) ran for minutes. Load the club's testers once and exclude them by id
// (`userId: { notIn }`, or drop rows in code after a raw query) instead.
export const loadClubTesterIds = async (
    prisma: Pick<PrismaService, 'user'>,
    workspaceId: string,
): Promise<string[]> => {
    const rows = await prisma.user.findMany({
        where: { isTester: true, workspaceMemberships: { some: { workspaceId } } },
        select: { id: true },
    })
    return rows.map((u) => u.id)
}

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
