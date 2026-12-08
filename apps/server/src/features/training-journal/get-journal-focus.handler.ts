import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    GetJournalFocusFeature,
    GetJournalFocusFeatureResponse,
} from './get-journal-focus.feature'
import { findCurrentFocus } from './journal-focus'
import { serializeEntry } from './schemas'

@Feature(GetJournalFocusFeature)
export class GetJournalFocusHandler
    implements IFeatureHandler<GetJournalFocusFeature, GetJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(f: GetJournalFocusFeature) {
        const entry = await findCurrentFocus(this.prisma, f)
        return { focus: entry ? serializeEntry(entry) : null }
    }
}
