export const DAYS = ['월', '화', '수', '목', '금'] as const;

export const MAX_CHUNK_RETRIES = 3;
export const STAGE_COUNT = 6;
export const MIN_SCHEDULE_GROUPS = 10; // 성공으로 간주할 최소 추출 건수
export const MAX_FULL_PIPELINE_RETRIES = 3;

export const calculateTotalWeeks = (startDateStr: string, endDateStr: string) => {
    if (!startDateStr || !endDateStr) return 4;
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return Math.max(1, Math.ceil(diffDays / 7));
};

export const parseScheduleRelaxed = (text: string, _defaultStartWeek: number) => {
    const result: { startDate?: string; schedule: unknown[][] } = { schedule: [] };

    // 1. startDate 찾기: YYYY-MM-DD 형식의 날짜만 감지 (안내 문구 제외)
    const dateMatch = text.match(/"startDate"\s*:\s*"(\d{4}-\d{2}-\d{2})"/);
    if (dateMatch) result.startDate = dateMatch[1];

    // 2. 강력한 정규식: AI가 뱉어낸 배열 [주차, 요일, 시작, 종료, 과목, 강사, 강의실] 강제 핀셋 추출 (+ 대신 *를 사용하여 빈 문자열 가능하게 수정)
    const regex = /\[\s*(\d+)\s*,\s*"([월화수목금])"\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\]/g;

    let match;
    while ((match = regex.exec(text)) !== null) {
        result.schedule.push([
            parseInt(match[1], 10), // 주차
            match[2],               // 요일
            parseInt(match[3], 10), // 시작교시
            parseInt(match[4], 10), // 종료교시
            match[5],               // 과목명
            match[6],               // 강사명
            match[7]                // 강의실
        ]);
    }

    // 3. 만약 정규식으로 못 잡았다면 통째로 JSON 파싱 시도 (최후의 보루)
    if (result.schedule.length === 0) {
        try {
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]);
                if (parsed.startDate) result.startDate = parsed.startDate;
                if (parsed.schedule && Array.isArray(parsed.schedule)) {
                    result.schedule = parsed.schedule;
                }
            }
        } catch (e) {
            // 무시하고 넘어감
        }
    }

    return result;
};

export const mergeTuplesDeduped = (arraysOfSchedules: unknown[][][]) => {
    const merged: unknown[][] = [];
    const seen = new Set<string>();

    for (const arr of arraysOfSchedules) {
        for (const item of arr) {
            if (!Array.isArray(item) || item.length < 7) continue;
            // 고유 식별키: 주차-요일-시작교시 (중복 방지)
            const key = `${item[0]}-${item[1]}-${item[2]}`;
            if (!seen.has(key)) {
                seen.add(key);
                merged.push(item);
            }
        }
    }
    return merged;
};

export const splitCsvIntoChunks = (csvText: string, chunksCount: number) => {
    const lines = csvText.split('\n');
    const chunkSize = Math.ceil(lines.length / chunksCount);
    const chunks = [];
    for (let i = 0; i < lines.length; i += chunkSize) {
        chunks.push(lines.slice(i, i + chunkSize).join('\n'));
    }
    return chunks;
};

export const buildSixStageWeekChunks = (totalWeeks: number) => {
    const stages = [];
    const weeksPerStage = Math.max(1, Math.floor(totalWeeks / STAGE_COUNT));

    for (let i = 0; i < STAGE_COUNT; i++) {
        const start = i * weeksPerStage + 1;
        const end = i === STAGE_COUNT - 1 ? totalWeeks : (i + 1) * weeksPerStage;
        stages.push({
            start,
            end,
            label: `${start}주차~${end}주차`
        });
    }
    return stages;
};