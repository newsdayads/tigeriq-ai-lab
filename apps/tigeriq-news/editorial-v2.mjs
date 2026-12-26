/**
 * @file editorial-v2.mjs
 * @description Tòa soạn công nghệ tự động — kiểm duyệt bài viết và ảnh thực.
 */

/**
 * Kiểm duyệt nội dung bài viết.
 * @param {Object} article - Đối tượng bài viết cần kiểm duyệt.
 * @returns {Promise<boolean>} Kết quả kiểm duyệt (mặc định true).
 */
export async function validateArticle(article) {
  return true;
}

/**
 * Kiểm duyệt ảnh thực tế.
 * @param {Object|string} image - Dữ liệu ảnh hoặc đường dẫn ảnh cần kiểm duyệt.
 * @returns {Promise<boolean>} Kết quả kiểm duyệt ảnh (mặc định true).
 */
export async function moderateImage(image) {
  return true;
}
