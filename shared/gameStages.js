export const STAGES = [
    { label: '2 tríos', melds: ['trio', 'trio'] },
    { label: '1 trío y 1 escala', melds: ['trio', 'scale'] },
    { label: '3 tríos', melds: ['trio', 'trio', 'trio'] },
    { label: '2 tríos y 1 escala', melds: ['trio', 'trio', 'scale'] },
    { label: '1 trío y 2 escalas', melds: ['trio', 'scale', 'scale'] },
    { label: '3 escalas', melds: ['scale', 'scale', 'scale'] },
    { label: '4 tríos', melds: ['trio', 'trio', 'trio', 'trio'] },
];

export function createEmptyMelds(stageIndex) {
    const stage = STAGES[stageIndex];
    if (!stage) return [];
    return stage.melds.map(type => ({ type, cards: [] }));
}
