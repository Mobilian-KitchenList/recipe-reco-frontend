import { useEffect, useState } from "react";
import "./CommunityPanel.css";

type Props = {
  apiBase: string;
  userId: string;
  setUserId: (value: string) => void;
};

type Recipe = {
  id: string;
  title: string;
  description?: string;
  image_url?: string;
  cooking_time?: string;
  difficulty?: string;
  like_count?: number;
  comment_count?: number;
  interest_count?: number;
  viewer_liked?: boolean;
  viewer_interested?: boolean;
  cuisine?: string;
  author?: {
    nickname?: string;
    creator_profile?: CreatorProfile;
  };
};

type CategoryProgress = {
  cuisine: string;
  recipe_count: number;
  title?: string;
  title_level: number;
  next_title_at?: number;
};

type CreatorProfile = {
  user_id: string;
  nickname?: string;
  level: number;
  tier_name?: string;
  xp: number;
  next_level_xp?: number;
  progress_percent: number;
  total_published_recipes: number;
  distinct_category_count: number;
  primary_title?: string;
  earned_titles: string[];
  category_progress: CategoryProgress[];
};

type Availability = {
  name: string;
  required_quantity?: number;
  required_unit?: string;
  available_quantity?: number;
  shortage_quantity?: number;
  status: "enough" | "insufficient" | "missing" | "unit_mismatch" | "unknown_requirement" | "optional_missing";
};

type ReadinessDetail = {
  recipe: Recipe & { ingredients?: Array<Record<string, unknown>>; steps?: Array<{ step_number: number; instruction: string; images: string[] }> };
  readiness: {
    can_cook: boolean;
    enough_count: number;
    shortage_count: number;
    ingredients: Availability[];
  };
};

type IngredientDraft = { name: string; quantity: string; unit: string; optional: boolean };
type StepDraft = { instruction: string; image: string };

const UNIT_OPTIONS = [
  ["g", "그램"], ["kg", "킬로그램"], ["ml", "밀리리터"], ["l", "리터"],
  ["tsp", "작은술"], ["tbsp", "큰술"], ["cup", "컵"], ["piece", "개"],
  ["clove", "쪽"], ["bunch", "단"], ["pack", "팩"], ["pinch", "약간"],
  ["serving", "인분"], ["bowl", "공기"], ["slice", "장"], ["can", "캔"]
];

const CUISINE_OPTIONS = ["한식", "양식", "중식", "일식", "동남아", "베이킹·디저트", "음료", "기타"];

const statusLabel: Record<Availability["status"], string> = {
  enough: "보유 충분",
  insufficient: "수량 부족",
  missing: "재료 없음",
  unit_mismatch: "단위 확인 필요",
  unknown_requirement: "필요량 미등록",
  optional_missing: "선택 재료 없음"
};

export default function CommunityPanel({ apiBase, userId, setUserId }: Props) {
  const [tab, setTab] = useState<"browse" | "interests" | "upload">("browse");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [interests, setInterests] = useState<Recipe[]>([]);
  const [readiness, setReadiness] = useState<ReadinessDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [commentRecipeId, setCommentRecipeId] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [creatorProfile, setCreatorProfile] = useState<CreatorProfile | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [servings, setServings] = useState("2");
  const [cuisine, setCuisine] = useState("한식");
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([
    { name: "", quantity: "", unit: "g", optional: false }
  ]);
  const [steps, setSteps] = useState<StepDraft[]>([{ instruction: "", image: "" }]);

  const authHeaders = (): Record<string, string> => ({
    "Content-Type": "application/json",
    "X-User-Id": userId.trim(),
    "X-User-Nickname": encodeURIComponent("KitchenList 회원")
  });

  const requireUser = () => {
    if (!userId.trim()) {
      setMessage("회원 ID를 먼저 입력해 주세요.");
      return false;
    }
    return true;
  };

  const loadRecipes = async () => {
    const headers = userId.trim() ? { "X-User-Id": userId.trim() } : undefined;
    const res = await fetch(`${apiBase}/api/v1/recipes?size=30`, { headers });
    if (!res.ok) throw new Error(`레시피 조회 실패 (${res.status})`);
    const data = await res.json() as { items: Recipe[] };
    setRecipes(data.items);
  };

  const loadInterests = async () => {
    if (!requireUser()) return;
    const res = await fetch(`${apiBase}/api/v1/recipes/me/interests?size=50`, { headers: authHeaders() });
    if (!res.ok) throw new Error(`관심 레시피 조회 실패 (${res.status})`);
    const data = await res.json() as { items: Recipe[] };
    setInterests(data.items);
  };

  const loadCreatorProfile = async () => {
    if (!userId.trim()) {
      setCreatorProfile(null);
      return;
    }
    const res = await fetch(`${apiBase}/api/v1/recipes/me/creator-profile`, { headers: authHeaders() });
    if (!res.ok) throw new Error(`요리사 프로필 조회 실패 (${res.status})`);
    setCreatorProfile(await res.json() as CreatorProfile);
  };

  useEffect(() => {
    if (tab === "browse") loadRecipes().catch((e: Error) => setMessage(e.message));
    if (tab === "interests" && userId.trim()) loadInterests().catch((e: Error) => setMessage(e.message));
  }, [tab]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadCreatorProfile().catch((e: Error) => setMessage(e.message));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [userId]);

  const toggleInteraction = async (recipe: Recipe, kind: "likes" | "interests") => {
    if (!requireUser()) return;
    const active = kind === "likes" ? !!recipe.viewer_liked : !!recipe.viewer_interested;
    const res = await fetch(`${apiBase}/api/v1/recipes/${recipe.id}/${kind}`, {
      method: active ? "DELETE" : "PUT",
      headers: authHeaders()
    });
    if (!res.ok) throw new Error(`처리 실패 (${res.status})`);
    const state = await res.json() as { active: boolean; count: number };
    setRecipes((prev) => prev.map((item) => item.id === recipe.id ? {
      ...item,
      ...(kind === "likes" ? { viewer_liked: state.active, like_count: state.count } : { viewer_interested: state.active, interest_count: state.count })
    } : item));
    setMessage(state.active ? (kind === "likes" ? "좋아요에 반영했습니다." : "관심 레시피에 저장했습니다.") : "목록에서 해제했습니다.");
  };

  const submitComment = async (recipeId: string) => {
    if (!requireUser() || !comment.trim()) return;
    const res = await fetch(`${apiBase}/api/v1/recipes/${recipeId}/comments`, {
      method: "POST", headers: authHeaders(), body: JSON.stringify({ content: comment.trim() })
    });
    if (!res.ok) throw new Error(`댓글 등록 실패 (${res.status})`);
    setRecipes((prev) => prev.map((item) => item.id === recipeId ? { ...item, comment_count: (item.comment_count || 0) + 1 } : item));
    setComment("");
    setCommentRecipeId(null);
    setMessage("댓글을 등록했습니다.");
  };

  const openReadiness = async (recipeId: string) => {
    if (!requireUser()) return;
    setLoading(true);
    setReadiness(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/recipes/me/interests/${recipeId}/readiness`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`재료 비교 실패 (${res.status})`);
      setReadiness(await res.json() as ReadinessDetail);
    } finally {
      setLoading(false);
    }
  };

  const updateIngredient = (index: number, patch: Partial<IngredientDraft>) => {
    setIngredients((prev) => prev.map((item, i) => i === index ? { ...item, ...patch } : item));
  };

  const updateStep = (index: number, patch: Partial<StepDraft>) => {
    setSteps((prev) => prev.map((item, i) => i === index ? { ...item, ...patch } : item));
  };

  const uploadImage = async (file: File, onUploaded: (url: string) => void) => {
    if (!requireUser()) return;
    const form = new FormData();
    form.append("file", file);
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/v1/recipes/images`, {
        method: "POST",
        headers: { "X-User-Id": userId.trim() },
        body: form
      });
      if (!res.ok) throw new Error(`사진 업로드 실패 (${res.status}): ${await res.text()}`);
      const data = await res.json() as { url: string };
      onUploaded(data.url);
      setMessage("사진을 업로드했습니다.");
    } finally {
      setLoading(false);
    }
  };

  const submitRecipe = async () => {
    if (!requireUser()) return;
    setLoading(true);
    setMessage("");
    try {
      const payload = {
        title, description, servings: Number(servings), cooking_time_minutes: Number(minutes),
        difficulty: "중", cuisine, cover_image_url: cover, tags: ["회원레시피"], publish: true,
        ingredients: ingredients.map((item) => ({ ...item, quantity: Number(item.quantity) })),
        steps: steps.map((step, index) => ({ step_number: index + 1, instruction: step.instruction, images: [step.image] }))
      };
      const res = await fetch(`${apiBase}/api/v1/recipes/member`, {
        method: "POST", headers: authHeaders(), body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`레시피 등록 실패 (${res.status}): ${await res.text()}`);
      const created = await res.json() as Recipe;
      setMessage(`“${created.title}” 레시피를 등록했습니다.`);
      await loadCreatorProfile();
      setTitle(""); setDescription(""); setCover("");
      setIngredients([{ name: "", quantity: "", unit: "g", optional: false }]);
      setSteps([{ instruction: "", image: "" }]);
      setTab("browse");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <section className="card communityHeader">
        <label>회원 ID</label>
        <input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Mongo userId" />
        <div className="communityTabs">
          <button className={tab === "browse" ? "active" : ""} onClick={() => setTab("browse")}>둘러보기</button>
          <button className={tab === "interests" ? "active" : ""} onClick={() => setTab("interests")}>관심 레시피</button>
          <button className={tab === "upload" ? "active" : ""} onClick={() => setTab("upload")}>레시피 등록</button>
        </div>
        {creatorProfile && <div className="creatorProfile">
          <div className="creatorLevel"><strong>Lv.{creatorProfile.level}</strong><div><b>{creatorProfile.tier_name || "첫 티어 준비 중"}</b><span>{creatorProfile.primary_title || "첫 칭호에 도전해 보세요"}</span></div></div>
          <div className="levelProgress"><div style={{ width: `${creatorProfile.progress_percent}%` }} /></div>
          <p>공개 레시피 {creatorProfile.total_published_recipes}개 · 요리 분야 {creatorProfile.distinct_category_count}개 · {creatorProfile.xp} XP{creatorProfile.next_level_xp ? ` / ${creatorProfile.next_level_xp} XP` : " · 최고 레벨"}</p>
          {creatorProfile.category_progress.some((item) => item.title) && <div className="titleChips">{creatorProfile.category_progress.filter((item) => item.title).map((item) => <span key={item.cuisine}>{item.title} <small>{item.recipe_count}</small></span>)}</div>}
        </div>}
        {message && <p className="communityMessage">{message}</p>}
      </section>

      {tab === "browse" && recipes.map((recipe) => (
        <article className="card recipeCommunityCard" key={recipe.id}>
          {recipe.image_url && <img src={recipe.image_url} alt="" className="recipeCover" />}
          {recipe.author?.creator_profile && <div className="authorBadge"><span>Lv.{recipe.author.creator_profile.level}</span><b>{recipe.author.creator_profile.tier_name || "티어 준비 중"}</b>{recipe.author.creator_profile.primary_title && <em>{recipe.author.creator_profile.primary_title}</em>}</div>}
          <h2>{recipe.title}</h2><p>{recipe.description}</p>
          <div className="recipeMeta"><span>{recipe.cuisine || "기타"}</span><span>{recipe.cooking_time || "시간 미등록"}</span><span>난이도 {recipe.difficulty || "-"}</span></div>
          <div className="reactionRow">
            <button className={recipe.viewer_liked ? "active" : ""} onClick={() => toggleInteraction(recipe, "likes").catch((e: Error) => setMessage(e.message))}>♥ {recipe.like_count || 0}</button>
            <button onClick={() => setCommentRecipeId(recipe.id)}>댓글 {recipe.comment_count || 0}</button>
            <button className={recipe.viewer_interested ? "active" : ""} onClick={() => toggleInteraction(recipe, "interests").catch((e: Error) => setMessage(e.message))}>★ 관심 {recipe.interest_count || 0}</button>
          </div>
          {commentRecipeId === recipe.id && <div className="commentComposer"><input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="댓글을 입력하세요" /><button onClick={() => submitComment(recipe.id).catch((e: Error) => setMessage(e.message))}>등록</button></div>}
        </article>
      ))}

      {tab === "interests" && <>
        {interests.map((recipe) => <article className="card interestCard" key={recipe.id}><div><strong>{recipe.title}</strong><p>{recipe.description}</p></div><button onClick={() => openReadiness(recipe.id).catch((e: Error) => setMessage(e.message))}>재료 확인</button></article>)}
        {loading && <section className="card">재고와 레시피를 비교하는 중...</section>}
        {readiness && <section className="card readinessCard">
          <h2>{readiness.recipe.title}</h2>
          <div className={readiness.readiness.can_cook ? "cookState ready" : "cookState shortage"}>{readiness.readiness.can_cook ? "지금 바로 만들 수 있어요" : `${readiness.readiness.shortage_count}개 재료를 채워야 해요`}</div>
          <div className="availabilityList">{readiness.readiness.ingredients.map((item) => <div className={`availability ${item.status}`} key={item.name}><div><strong>{item.name}</strong><span>{statusLabel[item.status]}</span></div><p>필요 {item.required_quantity ?? "?"}{item.required_unit || ""} · 보유 {item.available_quantity ?? 0}{item.required_unit || ""}{(item.shortage_quantity || 0) > 0 && <b> · 부족 {item.shortage_quantity}{item.required_unit}</b>}</p></div>)}</div>
        </section>}
      </>}

      {tab === "upload" && <section className="card uploadForm">
        <h2>내 레시피 등록</h2>
        <label>레시피명</label><input value={title} onChange={(e) => setTitle(e.target.value)} />
        <label>소개</label><textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        <label>요리 카테고리</label><select value={cuisine} onChange={(e) => setCuisine(e.target.value)}>{CUISINE_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}</select>
        <label>대표 사진</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadImage(file, setCover).catch((err: Error) => setMessage(err.message)); }} />
        {cover && <img src={cover} alt="대표 사진 미리보기" className="uploadPreview" />}
        <input value={cover} onChange={(e) => setCover(e.target.value)} placeholder="업로드된 대표 사진 URL" />
        <div className="twoCols"><div><label>인분</label><input type="number" min="1" value={servings} onChange={(e) => setServings(e.target.value)} /></div><div><label>조리시간(분)</label><input type="number" min="1" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div></div>
        <h3>재료</h3>{ingredients.map((item, index) => <div className="ingredientEditor" key={index}><input value={item.name} onChange={(e) => updateIngredient(index, { name: e.target.value })} placeholder="재료명" /><input type="number" min="0.01" step="0.01" value={item.quantity} onChange={(e) => updateIngredient(index, { quantity: e.target.value })} placeholder="수량" /><select value={item.unit} onChange={(e) => updateIngredient(index, { unit: e.target.value })}>{UNIT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><button className="removeButton" onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== index))}>삭제</button></div>)}
        <button className="secondaryButton" onClick={() => setIngredients((prev) => [...prev, { name: "", quantity: "", unit: "g", optional: false }])}>재료 추가</button>
        <h3>조리 단계</h3>{steps.map((step, index) => <div className="stepEditor" key={index}><strong>{index + 1}단계</strong><textarea value={step.instruction} onChange={(e) => updateStep(index, { instruction: e.target.value })} placeholder="조리 설명" /><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadImage(file, (url) => updateStep(index, { image: url })).catch((err: Error) => setMessage(err.message)); }} />{step.image && <img src={step.image} alt={`${index + 1}단계 사진`} className="uploadPreview" />}<input value={step.image} onChange={(e) => updateStep(index, { image: e.target.value })} placeholder="업로드된 단계 사진 URL (필수)" /><button className="removeButton" onClick={() => setSteps((prev) => prev.filter((_, i) => i !== index))}>단계 삭제</button></div>)}
        <button className="secondaryButton" onClick={() => setSteps((prev) => [...prev, { instruction: "", image: "" }])}>단계 추가</button>
        <button disabled={loading} onClick={() => submitRecipe().catch((e: Error) => setMessage(e.message))}>{loading ? "등록 중..." : "레시피 공개하기"}</button>
      </section>}
    </>
  );
}
