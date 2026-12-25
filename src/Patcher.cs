
using HarmonyLib;
using System;
using System.Linq;
using TMPro;
using UnityEngine;

namespace enslo.OniFontPatchJp
{
    [HarmonyPatch]
    public static class Patcher
    {
        public static CustomFontAssets Fonts;

        [HarmonyPrefix]
        [HarmonyPatch(typeof(Localization), nameof(Localization.SwapToLocalizedFont), new Type[] { typeof(string) })]
        public static bool SwapLocalizedFontGracefully(string fontname)
        {
            if (Localization.GetLocale()?.Lang != Localization.Language.Japanese)
            {
                return true; // Just proceed the original method, when the lauguage is not intended one.
            }

            try
            {
                Resources.FindObjectsOfTypeAll<TextStyleSetting>()
                    .Where(style => style.sdfFont != null)
                    .Do(style => style.sdfFont = SelectFont(style.sdfFont.name));

                Resources.FindObjectsOfTypeAll<LocText>()
                    .Where(text => text.font != null)
                    .Do(text => text.font = SelectFont(text.font.name));

                return false; // Skip the original method.
            }
            catch (Exception e)
            {
                Debug.LogWarning($"{CustomFontAssets.LogPrefix} Failed to replace the fonts. The font of the game is used instead.\n{e}");
                return true; // The original method overwrites all the fonts, including those already replaced.
            }
        }

        private static TMP_FontAsset SelectFont(string fontname)
        {
            return fontname switch
            {
                _ when fontname.StartsWith("GRAYSTROKE") || Fonts.Title.name == fontname => Fonts.Title,
                _ when fontname.StartsWith("Economica") || Fonts.Head.name == fontname => Fonts.Head,
                _ => Fonts.Description
            };
        }
    }
}
