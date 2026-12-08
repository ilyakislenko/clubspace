import { Feature, IFeatureHandler } from '@shelfjs/features'

import { Prisma, PrismaService } from '../../infrastructure/prisma'
import { ConflictError } from '../../shared/errors/shared.errors'
import { findOwnEntry } from './journal-focus'
import { journalEntryInclude, serializeEntry } from './schemas'
import {
    SetJournalFocusFeature,
    SetJournalFocusFeatureResponse,
} from './set-journal-focus.feature'

const MAX_ATTEMPTS = 2

// P2034: the transaction lost a serialization conflict (or a deadlock).
const isSerializationFailure = (e: unknown): boolean =>
    typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2034'

@Feature(SetJournalFocusFeature)
export class SetJournalFocusHandler
    implements IFeatureHandler<SetJournalFocusFeature, SetJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // The one focus for the next training: this note, unchecked; any other
    // unchecked focus is dropped. Checked ones keep their focusedAt (history).
    // Serializable, so two sets at once (two devices) can't both keep their
    // note: Postgres aborts one, which is retried once, then refused.
    async execute(f: SetJournalFocusFeature) {
        const entry = await findOwnEntry(this.prisma, f)
        for (let attempt = 1; ; attempt++) {
            try {
                const updated = await this.prisma.$transaction(
                    async (tx) => {
                        await tx.trainingJournalEntry.updateMany({
                            where: {
                                workspaceId: f.workspaceId,
                                userId: f.userId,
                                id: { not: entry.id },
                                focusedAt: { not: null },
                                checkedAt: null,
                            },
                            data: { focusedAt: null },
                        })
                        return await tx.trainingJournalEntry.update({
                            where: { id: entry.id },
                            data: {
                                focusedAt: new Date(),
                                checkedAt: null,
                                checkResult: null,
                                checkNote: null,
                            },
                            include: journalEntryInclude,
                        })
                    },
                    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
                )
                return serializeEntry(updated)
            } catch (e) {
                if (!isSerializationFailure(e)) throw e
                if (attempt >= MAX_ATTEMPTS) {
                    throw new ConflictError({
                        message: 'Фокус меняется одновременно — попробуйте ещё раз',
                    })
                }
            }
        }
    }
}
