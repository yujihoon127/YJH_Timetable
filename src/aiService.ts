export const callGeminiParsing = async (
  apiKey: string,
  excelData: string,
  mondayDescription: string,
  targetWeek: number,
  targetWeekEnd: number,
  modelName: string = 'gemini-2.5-flash',
  signal?: AbortSignal
): Promise<string> => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  const weekRangeText = targetWeek === targetWeekEnd ? `${targetWeek}주차` : `${targetWeek}주차부터 ${targetWeekEnd}주차까지`;

  const prompt = `
당신은 대한민국 국비지원 IT 교육 과정의 시간표를 전문적으로 파싱하는 AI입니다.
사용자가 아래에 제공한 세로형 엑셀 텍스트 데이터를 분석하여, ${weekRangeText}에 해당하는 수업 일정 전체를 빠짐없이 추출하세요.

[제공 데이터]
월요일 특이사항: "${mondayDescription}"
목표 주차 범위: ${weekRangeText}
엑셀 텍스트 (청크 분할본):
---
${excelData}
---

[추출 규칙]
1. 엑셀에서 날짜를 찾아 1주차 월요일 날짜(과정 시작일)를 파악하세요.
2. 지정된 범위(${weekRangeText})에 해당하는 월~금 수업만 추출하고, 범위를 벗어난 주차 내용은 포함하지 마세요.
3. 연강(이어지는 수업)은 하나로 묶어 [시작교시, 종료교시]로 표현하세요. (예: 1~4교시 연강이면 1, 4)
4. 요일은 '월', '화', '수', '목', '금' 중 하나만 사용하세요.
5. 공강/휴강/비어있는 칸은 결과에 포함하지 마세요.
6. 월요일 특이사항에 따라 해당 요일의 내용을 반영하세요.
7. 지정된 범위 내의 모든 요일의 일정을 빠짐없이 확인하세요.

[출력 형식] 아래 형식을 정확히 지켜서 순수 JSON만 출력하세요. 마크다운 백틱 절대 사용 금지.
{
  "startDate": "1주차 월요일 날짜(YYYY-MM-DD), 찾을 수 없으면 빈 문자열",
  "schedule": [
    [주차번호(숫자), "요일", 시각시작, 시간종료, "과목명", "강사명", "강의실명"],
    [${targetWeek}, "월", 1, 4, "과목명", "강사명", "강의실명"],
    [${targetWeek}, "화", 1, 8, "과목명", "강사명", "강의실명"],
    [${targetWeekEnd}, "금", 1, 8, "과목명", "강사명", "강의실명"]
  ]
}
`;


  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
      signal, // AbortController 신호 연결
    });

    if (!response.ok) {
      const errorData = await response.json();
      const errorMsg = errorData.error?.message || '';
      
      if (errorMsg.toLowerCase().includes('quota') || response.status === 429) {
        throw new Error(`[무료 제공량 초과 ⚠️]\n\n단기간(1분) 내 무료 호출 횟수 또는 일일 한도를 초과했습니다.\n\n(상세 원본: ${errorMsg})`);
      }
      if (errorMsg.toLowerCase().includes('api key') || response.status === 400 || response.status === 403) {
         throw new Error(`[API 키 오류 ❌]\n잘못된 API 키이거나 사용이 막힌 키입니다. 키를 다시 한번 확인해주세요.\n\n(상세 원본: ${errorMsg})`);
      }

      throw new Error(errorMsg || 'Gemini API 호출 중 알 수 없는 서버 오류가 발생했습니다.');
    }

    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  } catch (error: any) {
    console.error('Gemini API Error:', error);
    throw new Error(error.message || 'API 호출 실패');
  }
};
