import {
    assignedTopic,
    categorySuggestions,
    practiceKey,
    templateOfPlan,
} from './plan-templates-utils'

describe('categorySuggestions', () => {
    it("puts the club's own categories first, then the ready ones for its kind, each once", () => {
        expect(categorySuggestions('GRAPPLING', ['Свипы', null, 'гард', 'Свипы'])).toEqual([
            'Свипы',
            'гард',
            'Новичку',
            'Проход',
            'Стойка',
            'Защита',
        ])
    })

    it('offers neutral ready categories to a club of another or unknown kind', () => {
        expect(categorySuggestions('CUSTOM', [])).toEqual(['Новичку', 'Разминка', 'Техника'])
        expect(categorySuggestions(null, [' ', 'Растяжка '])).toEqual([
            'Растяжка',
            'Новичку',
            'Разминка',
            'Техника',
        ])
        expect(categorySuggestions('dance', [])).toContain('Связки')
    })
})

describe('assignedTopic', () => {
    it('names one plan, or lists several', () => {
        expect(assignedTopic('Педагог', ['Основы'])).toBe('Педагог выдал план «Основы»')
        expect(assignedTopic('Тренер', ['А', 'Б'])).toBe('Тренер выдал планы: «А», «Б»')
    })
})

describe('practiceKey / templateOfPlan', () => {
    it('keys a moment by video and start', () => {
        expect(practiceKey({ videoId: 'v1', startSec: 12 })).toBe('v1:12')
    })

    it('prefers the template published from a plan over the one it copies', () => {
        expect(templateOfPlan({ publishedAs: { id: 't1' }, templateId: 't2' })).toBe('t1')
        expect(templateOfPlan({ publishedAs: null, templateId: 't2' })).toBe('t2')
        expect(templateOfPlan({ publishedAs: null, templateId: null })).toBeNull()
    })
})
