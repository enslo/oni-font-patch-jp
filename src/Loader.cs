
using System;
using HarmonyLib;
using KMod;

namespace enslo.OniFontPatchJp
{
    public class Loader : UserMod2
    {
        public override void OnLoad(Harmony harmony)
        {
            // An update of the game may break the mod. The game must still be playable then, with its own font.
            // Not logged as an error, because the game shows the crash screen for errors.
            try
            {
                var rootPath = base.mod.file_source.GetRoot();
                var config = FontConfig.Load(rootPath);

                using (new CrashScreenSuppressor())
                {
                    Patcher.Fonts = CustomFontAssets.Load(rootPath, config);
                }

                harmony.PatchAll();
            }
            catch (Exception e)
            {
                Debug.LogWarning($"{CustomFontAssets.LogPrefix} Failed to load the fonts. The font of the game is used instead.\n{e}");
            }
        }
    }
}

// Hack for using record.
namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit { }
}
