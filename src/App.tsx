import { useMemo, useState } from "react";

type RecipeResult = {
  dishName: string;
  difficulty: string;
  time: string;
  ingredients: string[];
  steps: string[];
  tips: string[];
  rawText: string;
};

const LLM_API_BASE =
  (import.meta.env.VITE_LLM_API_BASE as string | undefined) || "/ollama-llm-api";

const DEFAULT_PROMPT = `너는 한국 가정식 요리 코치야.
아래 재료를 바탕으로 1인분 기준 레시피를 제안해줘.

[언어·문자 규칙 — 반드시 지킬 것]
- 본문은 모두 한국어(한글)로만 작성한다.
- 영어 단어를 쓰지 않는다. (예: aside, cook → "따로 두다", "익히다" 등 한글로)
- 일본어·중국어·번체 한자 문장을 섞지 않는다. (예: 調整, 熟, 中 불사용)
- 불·온도는 "약불/중불/센불", "중간 불 세기"처럼 한글로만 표현한다.
- 이상한 기호나 깨진 문자를 넣지 않는다.

응답 형식은 반드시 다음 섹션 순서를 지켜 (마크다운 굵게/별표 없이 평문으로):
요리명:
난이도:
조리시간:
재료:
- ...
조리순서:
1. ...
꿀팁:
- ... (여러 줄이면 각 줄을 - 로)`;

/** LLM이 마크다운(**굵게**, * 불릿, `1.  ` 단계)으로 줄 때도 파싱되게 정규화 */
function stripLine(line: string): string {
  return line
    .replace(/\*\*/g, "")
    .replace(/^#{1,6}\s+/, "")
    .trim();
}

function valueAfterLabel(line: string, label: string): string {
  const re = new RegExp(
    `^${label}\\s*[:：]\\s*(.*)$`
  );
  const m = stripLine(line).match(re);
  return m ? m[1].trim() : "";
}

/** LLM이 섞는 일본어 가나·흔한 영어·끼어든 한자 뭉치 등 표시용 정리 */
function polishRecipeLine(s: string): string {
  const hasHangul = /[가-힣]/.test(s);
  return s
    .replace(/\baside\b/gi, "따로")
    .replace(/\bcook\b/gi, "조리")
    .replace(/[\u3040-\u309f\u30a0-\u30ff]+/g, "")
    .replace(/[\u4e00-\u9fff]+/g, () => (hasHangul ? " " : ""))
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();
}

function parseRecipeText(text: string): RecipeResult {
  const lines = text.split(/\r?\n/).map(stripLine);

  const dishLine = lines.find((l) => /^요리명\s*[:：]/.test(l));
  const dishName =
    (dishLine && valueAfterLabel(dishLine, "요리명")) || "추천 레시피";

  const diffLine = lines.find((l) => /^난이도\s*[:：]/.test(l));
  const difficulty =
    (diffLine && valueAfterLabel(diffLine, "난이도")) || "-";

  const timeLine = lines.find((l) => /^조리시간\s*[:：]/.test(l));
  const time = (timeLine && valueAfterLabel(timeLine, "조리시간")) || "-";

  const ingredientStart = lines.findIndex((l) => /^재료\s*[:：]?/.test(l));
  const stepStart = lines.findIndex((l) => /^조리\s*순서\s*[:：]?/.test(l));
  const tipStart = lines.findIndex((l) => /^꿀팁\s*[:：]?/.test(l));

  const ingEnd =
    stepStart > ingredientStart
      ? stepStart
      : tipStart > ingredientStart
        ? tipStart
        : lines.length;

  const ingredients: string[] = [];
  if (ingredientStart >= 0) {
    for (let i = ingredientStart + 1; i < ingEnd; i++) {
      const line = lines[i];
      if (!line) continue;
      const bullet = line.match(/^\s*[-*]\s+(.+)$/);
      if (bullet) {
        ingredients.push(bullet[1].trim());
      }
    }
    const sameLine = valueAfterLabel(lines[ingredientStart], "재료");
    if (sameLine && ingredients.length === 0) {
      ingredients.push(sameLine);
    }
  }

  const stepEnd = tipStart > stepStart ? tipStart : lines.length;
  const steps: string[] = [];
  if (stepStart >= 0) {
    for (let i = stepStart + 1; i < stepEnd; i++) {
      const line = lines[i];
      if (!line) continue;
      const num = line.match(/^\d+\.\s*(.+)$/);
      if (num) {
        steps.push(num[1].trim());
      }
    }
  }

  const tips: string[] = [];
  if (tipStart >= 0) {
    const onHeader = valueAfterLabel(lines[tipStart], "꿀팁");
    let bulletCount = 0;
    for (let i = tipStart + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const b = line.match(/^\s*[*•-]\s+(.+)$/);
      if (b) {
        tips.push(b[1].trim());
        bulletCount += 1;
      }
    }
    if (bulletCount === 0) {
      if (onHeader) {
        tips.push(onHeader);
      } else {
        const rest = lines.slice(tipStart + 1).filter(Boolean).join(" ").trim();
        if (rest) tips.push(rest);
      }
    }
  }

  return {
    dishName: polishRecipeLine(dishName) || "추천 레시피",
    difficulty: polishRecipeLine(difficulty) || "-",
    time: polishRecipeLine(time) || "-",
    ingredients: ingredients.map((x) => polishRecipeLine(x)).filter(Boolean),
    steps: steps.map((x) => polishRecipeLine(x)).filter(Boolean),
    tips: tips.map((x) => polishRecipeLine(x)).filter(Boolean),
    rawText: text
  };
}

export default function App() {
  const [ingredients, setIngredients] = useState("양파, 달걀, 대파, 간장, 밥");
  const [extraRequest, setExtraRequest] = useState("매운맛은 약하게, 15분 내 조리");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string>("");
  const [lastRequestedAt, setLastRequestedAt] = useState<string>("");
  const model = "llama3.1";

  const parsed = useMemo(() => parseRecipeText(answer), [answer]);

  const onSubmit = async () => {
    if (!ingredients.trim()) {
      setError("재료를 1개 이상 입력해 주세요.");
      return;
    }

    setLoading(true);
    setError(null);
    setAnswer("");
    setLastRequestedAt(new Date().toLocaleTimeString("ko-KR"));

    const userPrompt = `${DEFAULT_PROMPT}

[보유 재료]
${ingredients}

[추가 요청]
${extraRequest || "없음"}`;

    try {
      const res = await fetch(`${LLM_API_BASE}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          prompt: userPrompt,
          stream: false,
          options: {
            temperature: 0.35,
            top_p: 0.9
          }
        })
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`LLM 요청 실패 (${res.status}): ${text}`);
      }

      const data = (await res.json()) as { response?: string };
      setAnswer(data.response || "응답이 비어 있습니다.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "알 수 없는 오류";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brandRow">
          <div className="brand">KitchenList AI</div>
          <span className="statusChip">LLM 연결</span>
        </div>
        <h1>오늘의 추천 레시피</h1>
        <p>보유 재료를 기반으로 개인 맞춤 요리 아이디어를 추천합니다.</p>
      </header>

      <main className="content">
        <section className="card">
          <div className="miniInfo">
            <span>모델: {model}</span>
            <span>마지막 요청: {lastRequestedAt || "-"}</span>
          </div>

          <label>보유 재료 (쉼표로 구분)</label>
          <textarea
            value={ingredients}
            onChange={(e) => setIngredients(e.target.value)}
            placeholder="예: 감자, 양파, 돼지고기, 고추장"
          />

          <label>추가 요청</label>
          <textarea
            value={extraRequest}
            onChange={(e) => setExtraRequest(e.target.value)}
            placeholder="예: 다이어트식, 국물 적게"
          />

          <button disabled={loading} onClick={onSubmit}>
            {loading ? "추천 생성 중..." : "레시피 추천 받기"}
          </button>

          {error && <p className="error">{error}</p>}
        </section>

        {answer && (
          <section className="card result">
            <h2>{parsed.dishName}</h2>
            <div className="chips">
              <span>난이도: {parsed.difficulty}</span>
              <span>조리시간: {parsed.time}</span>
            </div>

            <h3>재료</h3>
            <ul>
              {(parsed.ingredients.length ? parsed.ingredients : ["분석된 재료 없음"]).map(
                (item, idx) => (
                  <li key={`${item}-${idx}`}>{item}</li>
                )
              )}
            </ul>

            <h3>조리 순서</h3>
            <ol>
              {(parsed.steps.length ? parsed.steps : ["조리 단계 파싱 실패, 원문 확인"]).map(
                (step, idx) => (
                  <li key={`${step}-${idx}`}>{step.replace(/^\d+\.\s*/, "")}</li>
                )
              )}
            </ol>

            <h3>꿀팁</h3>
            {parsed.tips.length > 0 ? (
              <ul className="tipList">
                {parsed.tips.map((t, idx) => (
                  <li key={`${idx}-${t.slice(0, 20)}`}>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="mutedTip">꿀팁 없음</p>
            )}

            <details>
              <summary>원문 응답 보기</summary>
              <pre>{parsed.rawText}</pre>
            </details>
          </section>
        )}
      </main>
      <footer className="bottomNav">
        <a href="/home/">홈</a>
        <a href="/receipt/">영수증</a>
        <a href="/recipe/" className="active">레시피</a>
      </footer>
    </div>
  );
}
