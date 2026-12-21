// Never put provider payloads, database paths, stack traces or credentials in a toast.
export function errorFeedback(message: string, description?: string) {
  const title = message.trim() || "That didn’t work";
  const detail = description?.trim() ?? "";
  const combined = title + " " + detail;
  const unsafe =
    /(?:firebase(?:error)?|firestore|supabase|postgres|SQLSTATE|PGRST\d+|permission_denied|users\/[^ ]+\/|auth\/\S+|https?:\/\/|bearer\s+|api[-_ ]?key[=:]|\b[A-Z]+Error:|<!doctype|\bat \S+ \(.+:\d+|\{\s*"\w+"\s*:)/i;
  const safeTitle = unsafe.test(title) ? "Request could not finish" : title;
  if (/auth\/(?:invalid-credential|wrong-password|user-not-found)/i.test(combined))
    return {
      message: "Sign-in failed",
      description: "Check your email and password, or reset your password and try again.",
    };
  if (/permission.denied|unauthori[sz]ed|token.expired|auth\/user-disabled/i.test(combined))
    return {
      message: safeTitle,
      description: "Check that you’re signed in to the right account. Sign in again if your session expired.",
    };
  if (
    /failed to fetch|networkerror|load failed|network request failed|network-request-failed|net::|fetch failed/i.test(
      combined,
    )
  )
    return {
      message: safeTitle,
      description:
        "Check your internet connection. If you tried to save, check the journal before trying again.",
    };
  if (/PGRST003|gateway time.?out|connection pool|504\b|aborted due to timeout/i.test(combined))
    return {
      message: safeTitle,
      description:
        "The journal service took too long to reply. Check for saved changes before retrying in a minute.",
    };
  if (
    unsafe.test(combined) ||
    /^(unknown error|undefined|null|\[object object\]|internal server error)$/i.test(detail)
  )
    return {
      message: safeTitle,
      description:
        "We couldn’t confirm the request. Check for saved changes and retry. If it keeps happening, report it in Feedback.",
    };
  if (detail) return { message: safeTitle, description: detail };
  if (/copy/i.test(title))
    return {
      message: safeTitle,
      description: "Allow clipboard access or select the text and copy it manually.",
    };
  if (/image/i.test(title)) return { message: safeTitle, description: "Try a smaller PNG or JPEG file." };
  if (/delete/i.test(title))
    return {
      message: safeTitle,
      description: "Check your connection and refresh the list before trying again.",
    };
  return { message: safeTitle, description: undefined };
}
