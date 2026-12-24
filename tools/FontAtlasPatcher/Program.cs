using enslo.OniFontPatchJp.FontAtlasPatcher;

if (args.Length != 3)
{
    Console.Error.WriteLine("Usage: FontAtlasPatcher <directory of bundles> <directory of glyphs> <output directory>");
    return 1;
}

var (bundleDirectory, glyphDirectory, outputDirectory) = (args[0], args[1], args[2]);

try
{
    var glyphsByFont = Directory.GetDirectories(glyphDirectory).ToDictionary(
        directory => Path.GetFileName(directory),
        directory => Directory.GetFiles(directory, "*.png").Order(StringComparer.Ordinal).Select(GlyphImage.Load).ToList());

    // An image in a different size is likely to have been scaled by mistake.
    foreach (var glyphs in glyphsByFont.Values)
    {
        if (glyphs.Find(glyph => glyph.ImageHeight != glyphs[0].ImageHeight) is { } odd)
        {
            throw new InvalidDataException($"{odd.Name}: The height is {odd.ImageHeight} px, but {glyphs[0].Name} is {glyphs[0].ImageHeight} px high. All images for a font must have the same height.");
        }
    }

    // The bundles are at <platform>/fonts.bundle, and are written to the same path in the output directory.
    Parallel.ForEach(Directory.GetFiles(bundleDirectory, "*.bundle", SearchOption.AllDirectories), path =>
    {
        var relativePath = Path.GetRelativePath(bundleDirectory, path);
        foreach (var message in BundlePatcher.Patch(path, Path.Combine(outputDirectory, relativePath), glyphsByFont))
        {
            Console.WriteLine($"{relativePath}: {message}");
        }
    });
}
catch (Exception e)
{
    // The format that MSBuild recognizes as an error.
    var cause = e is AggregateException aggregate ? aggregate.InnerException! : e;
    Console.Error.WriteLine($"FontAtlasPatcher : error : {cause.Message}");
    return 1;
}

return 0;
