import { loadWords, word } from "@/lib/customer-words";
import type { TemplateKey } from "@/lib/delivery-templates";

/** A delivery text's words as the Owner set them on Settings > Wording (his approved words to start). Server only. */
export async function deliveryTextBody(key: TemplateKey): Promise<string> {
  await loadWords();
  return word(`deliverytext.${key}`);
}
