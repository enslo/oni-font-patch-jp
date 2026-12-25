using System;
using HarmonyLib;
using UnityEngine;

namespace enslo.OniFontPatchJp
{
    /// <summary>
    /// Keeps the crash screen of the game from being shown while it exists.
    /// </summary>
    /// <remarks>
    /// The game shows the crash screen whenever an error is logged, even if the error is handled.
    /// Unity itself logs errors when it fails to load an asset bundle, and there is no other way to prevent the crash screen.
    /// </remarks>
    internal sealed class CrashScreenSuppressor : IDisposable
    {
        private readonly Application.LogCallback handler;

        public CrashScreenSuppressor()
        {
            var reporter = UnityEngine.Object.FindFirstObjectByType<KCrashReporter>();
            var method = AccessTools.Method(typeof(KCrashReporter), "HandleLog");

            if (reporter == null || method == null)
            {
                return;
            }

            // Equal to the one the reporter has registered, because the target and the method are the same.
            handler = Delegate.CreateDelegate(typeof(Application.LogCallback), reporter, method, false) as Application.LogCallback;
            Application.logMessageReceived -= handler;
        }

        public void Dispose()
        {
            if (handler != null)
            {
                Application.logMessageReceived += handler;
            }
        }
    }
}
