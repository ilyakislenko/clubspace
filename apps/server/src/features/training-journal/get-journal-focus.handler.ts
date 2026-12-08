import { Feature, IFeatureHandler } from '@shelfjs/features'

import { PrismaService } from '../../infrastructure/prisma'
import {
    GetJournalFocusFeature,
    GetJournalFocusFeatureResponse,
} from './get-journal-focus.feature'
import { findFocuses } from './journal-focus'
import { serializeEntry } from './schemas'

@Feature(GetJournalFocusFeature)
export class GetJournalFocusHandler
    implements IFeatureHandler<GetJournalFocusFeature, GetJournalFocusFeatureResponse>
{
    constructor(private readonly prisma: PrismaService) {}

    async execute(f: GetJournalFocusFeature) {
        const focuses = (await findFocuses(this.prisma, f, new Date())).map(serializeEntry)
        return { focuses, focus: focuses[0] ?? null }
    }
}
