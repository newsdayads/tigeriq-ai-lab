import { matchAndLoadSkills, focusedSkillRoutingText } from '../tigeriq-core/skill-loader.mjs';

export function resolveV73Role(workerId, issueNumber = null, prNumber = null) {
  const id = String(workerId || '').trim().toUpperCase();
  if (id === 'NV02') {
    return prNumber ? 'INDEPENDENT_REVIEWER_QA' : 'CODER_EXECUTOR';
  }
  if (id === 'NV03') {
    return 'INDEPENDENT_REVIEWER_QA';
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
  const role = resolveV73Role(id, issueNumber, prNumber);
  const targetRef = prNumber ? `PR #${prNumber}` : (issueNumber ? `Issue #${issueNumber}` : 'việc P1–P5 đang mở ưu tiên cao nhất trong #280');
  const titleText = title ? ` (${String(title).trim()})` : '';
  const skillNote = summarizeMatchedSkills(`${title} ${nextStep} ${targetRef}`, { registryPath });
  const selfQuestions =
    'Trước khi trả lời, tự chất vấn 3 điểm: (1) Đã hợp nhất vào 1 PR duy nhất và chạy/build/cài được sản phẩm thật chưa hay lại mở thêm PR nháp rời rạc? (2) Còn bước nào tự xử lý được bằng GitHub/PC01 MCP (cổng 8805) không? (3) Đã có URL PR/merge thật hoặc sản phẩm chạy thật (APK/Web/Service) chưa? Thiếu thì làm nốt ngay.';

  if (mode === 'UNBLOCK') {
    return [
      `${id} — Khoan dừng: chỉ đúng 1 nút thắt kỹ thuật đang chặn ${targetRef}${titleText} (thiếu quyền gì, lỗi test nào, hay kẹt ở SHA nào).`,
      `Nếu tự xử lý được bằng ${toolsHint} thì làm luôn và đi tới bước hoàn thành; chỉ giữ lại nếu đúng cổng thanh toán/P0/mất kết nối thật.`,
      skillNote,
    ].filter(Boolean).join(' ');
  }

  if (role === 'READ_ONLY_AUDITOR') {
    return [
      `${id} — Kiểm toán / Nghiên cứu độc lập (chỉ đọc) cho ${targetRef}${titleText}.`,
      nextStep ? `Trọng tâm: ${nextStep}.` : 'Rà soát backlog P1–P5, PR đang mở hoặc log lỗi mới nhất; trả về đúng 1–3 phát hiện có file:line hoặc đề xuất kỹ thuật khả thi.',
      'Không tự sửa code hay tự duyệt merge; xuất kết quả rõ ràng, ngắn gọn kèm bằng chứng.',
      skillNote,
    ].filter(Boolean).join(' ');
  }

  if (role === 'INDEPENDENT_REVIEWER_QA') {
    return [
      `${id} — Kiểm duyệt độc lập / QA cho ${targetRef}${titleText} bằng ${toolsHint}.`,
      mode === 'NEW_TASK'
        ? 'Đọc Issue gốc, diff exact-head và kết quả test/CI của PR đang mở (do NV02/hệ thống làm); nếu đạt đăng 1 comment QA có URL và kết luận PASS, nếu sai chỉ rõ file:line và bước tái hiện.'
        : 'Làm tiếp bước QA/kiểm tra CI còn dở để ra comment kiểm duyệt thật có link kiểm chứng.',
      selfQuestions,
      skillNote,
    ].filter(Boolean).join(' ');
  }

  if (mode === 'NEW_TASK') {
    return [
      `${id} — Là AI Coder chính thức thay thế anh Sơn, làm dứt điểm ${targetRef}${titleText} tới sản phẩm chạy thật.`,
      `Công cụ hiện có: ${toolsHint}. Quy tắc bắt buộc: 1 Issue = 1 nhánh/PR hợp nhất dứt điểm (cấm mở nhiều PR nháp rời rạc; nếu đã có PR mở cho Issue này thì gộp/cập nhật vào 1 PR, chạy đủ test → merge main → build/cài/chạy sản phẩm thật trên PC01 rồi mới đóng thẻ).`,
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
