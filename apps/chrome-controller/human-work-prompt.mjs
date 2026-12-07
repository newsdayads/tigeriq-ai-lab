import { matchAndLoadSkills, focusedSkillRoutingText } from '../tigeriq-core/skill-loader.mjs';

const GRANDFATHERED_NV02_EXECUTOR = new Set([5935, 5955, 5853]);

export function resolveV73Role(workerId, issueNumber = null) {
  const id = String(workerId || '').trim().toUpperCase();
  const num = Number(issueNumber || 0);
  if (id === 'NV02') {
    return GRANDFATHERED_NV02_EXECUTOR.has(num) ? 'CODER_EXECUTOR' : 'INDEPENDENT_REVIEWER_QA';
  }
  if (id === 'NV03') {
    return GRANDFATHERED_NV02_EXECUTOR.has(num) ? 'INDEPENDENT_REVIEWER_QA' : 'CODER_EXECUTOR';
  }
  if (id === 'NV04') return 'READ_ONLY_AUDITOR';
  return 'CODER_EXECUTOR';
}

function summarizeMatchedSkills(objectiveText, options = {}) {
  try {
    const res = matchAndLoadSkills(focusedSkillRoutingText(objectiveText), {
      maxSkills: 2,
      maxChars: 2400,
      ...(options.registryPath ? { registryPath: options.registryPath } : {}),
    });
    if (!res?.skills?.length) return '';
    return `Skills ACTIVE áp dụng: ${res.skills.map((s) => `${s.id} (v${s.version})`).join(', ')}.`;
  } catch {
    return '';
  }
}

export function buildHumanWorkPrompt({
  workerId = 'NV02',
  mode = 'CONTINUE',
  issueNumber = null,
  prNumber = null,
  title = '',
  nextStep = '',
  toolsHint = 'GitHub connector + PC01 MCP (cổng 8805 nếu được cấp)',
  registryPath,
} = {}) {
  const id = String(workerId || 'NV02').trim().toUpperCase();
  const role = resolveV73Role(id, issueNumber);
  const targetRef = prNumber ? `PR #${prNumber}` : (issueNumber ? `Issue #${issueNumber}` : 'việc P1–P5 đang mở ưu tiên cao nhất trong #280');
  const titleText = title ? ` (${String(title).trim()})` : '';
  const skillNote = summarizeMatchedSkills(`${title} ${nextStep} ${targetRef}`, { registryPath });
  const selfQuestions =
    'Trước khi trả lời, tự chất vấn 3 điểm: (1) Đã sửa/kiểm chứng trực tiếp trên code, PR hoặc comment thật chưa hay mới phân tích lý thuyết? (2) Còn bước nào tự xử lý được bằng công cụ hiện có không? (3) Đã có URL bằng chứng thật hoặc đúng 1 nút thắt kỹ thuật cụ thể chưa? Thiếu thì làm nốt ngay.';

  if (mode === 'UNBLOCK') {
    return [
      `${id} — Khoan dừng: chỉ đúng 1 nút thắt kỹ thuật đang chặn ${targetRef}${titleText} (thiếu quyền gì, lỗi test nào, hay kẹt ở SHA nào).`,
      `Nếu tự xử lý được bằng ${toolsHint} thì làm luôn và đi tới bước hoàn thành; chỉ giữ lại nếu đúng cổng thanh toán/P0/mất kết nối thật.`,
      skillNote,
    ].filter(Boolean).join(' ');
  }

  if (role === 'INDEPENDENT_REVIEWER_QA') {
    return [
      `${id} — Kiểm duyệt độc lập (Registry V73) cho ${targetRef}${titleText} bằng ${toolsHint}.`,
      mode === 'NEW_TASK'
        ? 'Đọc Issue gốc, diff exact-head và kết quả test/CI; nếu đạt đăng 1 comment QA có URL và kết luận PASS, nếu sai chỉ rõ file:line và bước tái hiện.'
        : 'Làm tiếp bước QA còn dở để ra comment kiểm duyệt thật có link kiểm chứng.',
      selfQuestions,
      skillNote,
    ].filter(Boolean).join(' ');
  }

  if (mode === 'NEW_TASK') {
    return [
      `${id} — Làm dứt điểm ${targetRef}${titleText} (vai trò Coder theo Registry V73).`,
      `Công cụ hiện có: ${toolsHint}. Kiểm tra code & CI trên main, tự sửa thẳng code trên nhánh riêng, chạy kiểm thử và gửi lại link PR + kết quả thật — không dừng ở thanh tra thủ tục chung chung.`,
      nextStep ? `Bước cần chốt: ${nextStep}.` : '',
      selfQuestions,
      skillNote,
    ].filter(Boolean).join(' ');
  }

  return [
    `${id} — Làm tiếp bước kế tiếp để ra kết quả thật cho ${targetRef}${titleText}.`,
    nextStep ? `Trọng tâm lượt này: ${nextStep}.` : 'Hoàn thiện phần mã/kiểm thử/PR đang dở tới khi có URL bằng chứng thật.',
    selfQuestions,
    skillNote,
  ].filter(Boolean).join(' ');
}
