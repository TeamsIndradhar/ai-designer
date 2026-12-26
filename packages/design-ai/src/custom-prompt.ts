/** The user's own words (the custom prompt): instructions to follow, not background information. */
export const customPrompt = (text: string | null | undefined) =>
  text?.trim()
    ? `The designer's instructions — follow them; where they differ from the image, they win: ${text.trim()}`
    : null;
