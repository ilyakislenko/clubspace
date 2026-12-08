import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    GetJournalFocusFeature,
    GetJournalFocusFeatureResponse,
} from './get-journal-focus.feature'
import { findFocuses } from './journal-focus'
import { serializeEntries } from './schemas'

@Feature(GetJournalFocusFeature)
export class GetJournalFocusHandler
    implements IFeatureHandler<GetJournalFocusFeature, GetJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    // Like the list's plan filter: scoped to the caller's own notes, so
    // another member's (or an unknown) plan simply has none.
    async execute(f: GetJournalFocusFeature) {
        const rows = await findFocuses(this.prisma, f, new Date(), f.payload.planId)
        const focuses = await serializeEntries(this.prisma, rows)
        return { focuses, focus: focuses[0] ?? null }
    }
}
