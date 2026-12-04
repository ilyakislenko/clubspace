import { PrismaService } from '../../infrastructure/prisma'
import {
    ConflictError,
    ForbiddenError,
    NotFoundError,
} from '../../shared/errors/shared.errors'
import { RbacService } from '../../shared/services/rbac.service'

const STATUS_MESSAGE: Record<string, string> = {
    APPROVED: 'Заявка уже одобрена',
    DECLINED: 'Заявка уже отклонена',
    CANCELLED: 'Ученик отменил эту заявку',
}

// Shared by approve and decline: who may decide a member's purchase request —
// the same people who may sell them an abonement (assign-subscription).
// Admin scope (owner included) decides any; a coach decides the requests of
// members they may write (their groups or directions), never their own.
export const loadDecidablePurchaseRequest = async (
    prisma: PrismaService,
    rbac: RbacService,
    f: {
        workspaceId: string
        requestId: string
        invokerUserId: string
        roleName: string | null
        isSuperAdmin: boolean
    },
) => {
    const ctx = await rbac.resolveCoachScope({
        userId: f.invokerUserId,
        workspaceId: f.workspaceId,
        roleName: f.roleName,
        isSuperAdmin: f.isSuperAdmin,
    })
    const row = await prisma.subscriptionPurchaseRequest.findFirst({
        where: { id: f.requestId, workspaceId: f.workspaceId },
        include: {
            user: {
                select: { firstname: true, lastname: true, email: true },
            },
            plan: {
                select: {
                    name: true,
                    price: true,
                    currency: true,
                    isActive: true,
                    directions: { select: { directionId: true } },
                },
            },
            workspace: { select: { timezone: true, type: true } },
        },
    })
    if (!row) {
        throw new NotFoundError({ message: 'Заявка на покупку не найдена' })
    }
    const clubWide = rbac.canWriteAllGroups(ctx)
    if (!clubWide && row.userId === f.invokerUserId) {
        throw new ForbiddenError({
            message: 'Нельзя рассматривать собственную заявку на покупку',
        })
    }
    await rbac.assertCanWriteMember(ctx, row.userId)
    if (row.status !== 'PENDING') {
        throw new ConflictError({
            message: STATUS_MESSAGE[row.status] ?? 'Заявку уже рассмотрели',
        })
    }
    return { row, clubWide }
}

export const RACE_MESSAGE = 'Заявку только что рассмотрели — обновите экран'
