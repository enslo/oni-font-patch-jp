
using System;
using System.Collections.Generic;
using System.Globalization;
using HarmonyLib;
using TMPro;
using UnityEngine;
using UnityEngine.TextCore;
using UnityEngine.TextCore.LowLevel;

namespace enslo.OniFontPatchJp
{
    /// <summary>
    /// Converts a font asset in the legacy format (created with TextMesh Pro 1.3 or older) into the current one.
    /// </summary>
    /// <remarks>
    /// TextMesh Pro used to do this by itself when a font asset was loaded, but the one bundled with Unity 6 no longer does.
    /// Without the conversion, a legacy font asset has no glyphs and no atlas texture.
    /// The conversion here is the same as the one TextMesh Pro 3.0 did, except that empty glyphs are left out (see IsMissing).
    /// </remarks>
    public static class LegacyFontAssetUpgrader
    {
        private const string CurrentVersion = "1.1.0";

        /// <summary>A legacy font asset has no version, because the field did not exist when it was created.</summary>
        public static bool IsLegacy(TMP_FontAsset font)
        {
            return string.IsNullOrEmpty(font.version);
        }

        public static void Upgrade(TMP_FontAsset font)
        {
#pragma warning disable CS0618 // The obsolete property is the only public way to read the legacy data.
            var legacyFace = font.fontInfo;
#pragma warning restore CS0618
            var legacyGlyphs = GetField<List<TMP_Glyph>>(font, "m_glyphInfoList");

            if (legacyFace is null || legacyGlyphs is null || legacyGlyphs.Count == 0 || font.atlas == null)
            {
                throw new InvalidOperationException($"The font asset [{font.name}] has no legacy data to convert.");
            }

            var face = font.faceInfo;
            face.familyName = legacyFace.Name;
            face.styleName = string.Empty;
            face.pointSize = (int)legacyFace.PointSize;
            face.scale = legacyFace.Scale;
            face.lineHeight = legacyFace.LineHeight;
            face.ascentLine = legacyFace.Ascender;
            face.capLine = legacyFace.CapHeight;
            face.meanLine = legacyFace.CenterLine;
            face.baseline = legacyFace.Baseline;
            face.descentLine = legacyFace.Descender;
            face.superscriptOffset = legacyFace.SuperscriptOffset;
            face.superscriptSize = legacyFace.SubSize;
            face.subscriptOffset = legacyFace.SubscriptOffset;
            face.subscriptSize = legacyFace.SubSize;
            face.underlineOffset = legacyFace.Underline;
            face.underlineThickness = legacyFace.UnderlineThickness;
            face.strikethroughOffset = legacyFace.strikethrough;
            face.strikethroughThickness = legacyFace.strikethroughThickness;
            face.tabWidth = legacyFace.TabWidth;
            font.faceInfo = face;

            var atlasHeight = (int)legacyFace.AtlasHeight;
            font.atlasTextures = new[] { font.atlas };
            SetField(font, "m_AtlasWidth", (int)legacyFace.AtlasWidth);
            SetField(font, "m_AtlasHeight", atlasHeight);
            SetField(font, "m_AtlasPadding", (int)legacyFace.Padding);
            SetField(font, "m_AtlasRenderMode", GlyphRenderMode.SDFAA);

            var glyphs = new List<Glyph>(legacyGlyphs.Count + 1);
            var characters = new List<TMP_Character>(legacyGlyphs.Count + 1);
            var hasSpace = false;

            for (var i = 0; i < legacyGlyphs.Count; i++)
            {
                var legacy = legacyGlyphs[i];
                if (IsMissing(legacy))
                {
                    continue;
                }

                // The legacy format measures y from the top of the atlas, and the current one from the bottom.
                var rect = new GlyphRect(
                    (int)legacy.x,
                    atlasHeight - (int)(legacy.y + legacy.height + 0.5f),
                    (int)(legacy.width + 0.5f),
                    (int)(legacy.height + 0.5f));
                var metrics = new GlyphMetrics(legacy.width, legacy.height, legacy.xOffset, legacy.yOffset, legacy.xAdvance);
                var glyph = new Glyph((uint)i + 1, metrics, rect, legacy.scale, 0);

                glyphs.Add(glyph);
                characters.Add(new TMP_Character((uint)legacy.id, font, glyph));
                hasSpace |= legacy.id == ' ';
            }

            if (!hasSpace)
            {
                var glyph = new Glyph(0, new GlyphMetrics(0, 0, 0, 0, face.ascentLine / 5), GlyphRect.zero, 1.0f, 0);

                glyphs.Add(glyph);
                characters.Add(new TMP_Character(' ', font, glyph));
            }

            SetField(font, "m_GlyphTable", glyphs);
            SetField(font, "m_CharacterTable", characters);
            SetField(font, "m_Version", CurrentVersion);

            // Rebuilds the lookup tables from the glyphs and the characters set above.
            font.ReadFontAssetDefinition();
        }

        /// <summary>
        /// Tells whether the glyph stands for a character that the font does not have.
        /// </summary>
        /// <remarks>
        /// The font asset has an empty glyph for every character that was requested when it was created but was not in the font.
        /// TextMesh Pro would take it as an existing one and draw a blank, instead of looking for the character in the fallback fonts.
        /// </remarks>
        private static bool IsMissing(TMP_Glyph glyph)
        {
            if (glyph.width > 0 && glyph.height > 0)
            {
                return false;
            }

            var character = (char)glyph.id;
            var isBlankByNature = char.IsWhiteSpace(character)
                || char.IsControl(character)
                || CharUnicodeInfo.GetUnicodeCategory(character) == UnicodeCategory.Format;

            return !isBlankByNature;
        }

        private static T GetField<T>(TMP_FontAsset font, string name) where T : class
        {
            return FindField(name).GetValue(font) as T;
        }

        private static void SetField(TMP_FontAsset font, string name, object value)
        {
            FindField(name).SetValue(font, value);
        }

        private static System.Reflection.FieldInfo FindField(string name)
        {
            return AccessTools.Field(typeof(TMP_FontAsset), name)
                ?? throw new MissingFieldException(nameof(TMP_FontAsset), name);
        }
    }
}
