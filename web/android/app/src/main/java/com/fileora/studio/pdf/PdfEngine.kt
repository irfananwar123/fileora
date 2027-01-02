package com.fileora.studio.pdf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import com.fileora.studio.BuildConfig
import com.fileora.studio.data.ToolSpec
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.tom_roush.pdfbox.multipdf.PDFMergerUtility
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.encryption.AccessPermission
import com.tom_roush.pdfbox.pdmodel.encryption.StandardProtectionPolicy
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.interactive.action.PDActionURI
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotation
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationLink
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem
import com.tom_roush.pdfbox.text.PDFTextStripper
import com.tom_roush.pdfbox.text.TextPosition
import java.util.zip.CRC32
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.StringReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

data class EngineResult(
    val summary: String,
    val pages: Int? = null,
    val inputBytes: Long = 0L,
)

class EngineException(message: String) : Exception(message)

object PdfEngine {
    private const val MAX_PAGES_RENDER = 80

    suspend fun run(
        context: Context,
        tool: ToolSpec,
        inputs: List<File>,
        options: Map<String, String>,
        output: File,
        onProgress: (Int, String) -> Unit = { _, _ -> },
    ): EngineResult = withContext(Dispatchers.IO) {
        if (inputs.isEmpty()) throw EngineException("Choose at least one file first.")
        inputs.forEach { if (!it.isFile || it.length() == 0L) throw EngineException("${it.name} is empty or unreadable.") }
        val inputBytes = inputs.sumOf { it.length() }
        onProgress(8, "Preparing ${tool.name}")
        val result = when (tool.id) {
            "merge-pdf" -> mergePdf(inputs, output, onProgress)
            "split-pdf" -> splitPdf(inputs.first(), output, onProgress)
            "split-pdf-by-size" -> splitPdfBySize(inputs.first(), output, options, onProgress)
            "split-odd-even" -> splitOddEven(inputs.first(), output, onProgress)
            "remove-blank-pages" -> removeBlankPages(inputs.first(), output, onProgress)
            "extract-pdf-pages" -> extractPages(inputs.first(), output, options, onProgress)
            "rotate-pdf" -> rotatePdf(inputs.first(), output, options, onProgress)
            "delete-pages" -> deletePages(inputs.first(), output, options, onProgress)
            "duplicate-pages" -> duplicatePages(inputs.first(), output, options, onProgress)
            "reverse-pages" -> reversePages(inputs.first(), output, onProgress)
            "add-blank-pages" -> addBlankPages(inputs.first(), output, options, onProgress)
            "compress-pdf" -> compressPdf(context, inputs.first(), output, onProgress)
            "inspect-pdf" -> inspectPdf(inputs.first(), output, onProgress)
            "summarize-pdf" -> summarizePdf(inputs.first(), output, onProgress)
            "pdf-to-text" -> pdfToText(inputs.first(), output, onProgress)
            "pdf-to-docx", "pdf-to-word" -> pdfToDocx(inputs.first(), output, onProgress)
            "pdf-to-png" -> pdfToImages(context, inputs.first(), output, "png", onProgress)
            "pdf-to-jpg" -> pdfToImages(context, inputs.first(), output, "jpg", onProgress)
            "image-to-pdf" -> imagesToPdf(context, inputs, output, onProgress)
            "scan-enhance" -> scanEnhance(context, inputs, output, onProgress)
            "docx-to-pdf" -> textToPdf(extractDocxText(inputs.first()), output, onProgress)
            "pptx-to-pdf" -> textToPdf(extractPptxText(inputs.first()), output, onProgress)
            "txt-to-pdf" -> textToPdf(inputs.first().readText(Charsets.UTF_8), output, onProgress)
            "id-card-maker" -> idCardToPdf(inputs, output, options, onProgress)
            "protect-pdf" -> protectPdf(inputs.first(), output, options, onProgress)
            "unlock-pdf" -> unlockPdf(inputs.first(), output, options, onProgress)
            "protect-unlock-pdf" -> protectPdf(inputs.first(), output, options, onProgress)
            "jpg-to-png" -> convertImage(inputs.first(), output, "png", options, onProgress)
            "png-to-jpg" -> convertImage(inputs.first(), output, "jpg", options, onProgress)
            "webp-to-png" -> convertImage(inputs.first(), output, "png", options, onProgress)
            "image-to-webp" -> convertImage(inputs.first(), output, "webp", options, onProgress)
            "resize-image" -> convertImage(inputs.first(), output, "png", options, onProgress)
            "docx-to-text" -> writeText(output, extractDocxText(inputs.first()), onProgress)
            "pptx-to-text" -> writeText(output, extractPptxText(inputs.first()), onProgress)
            "txt-to-docx" -> writeDocx(inputs.first().readText(Charsets.UTF_8), output, onProgress)
            "csv-to-xlsx" -> csvToXlsx(inputs.first(), output, onProgress)
            "xlsx-to-csv" -> xlsxToCsv(inputs.first(), output, onProgress)
            "add-page-numbers" -> addPageNumbers(inputs.first(), output, options, onProgress)
            "watermark-pdf" -> watermarkPdf(inputs.first(), output, options, onProgress)
            "bates-number" -> batesNumber(inputs.first(), output, options, onProgress)
            "add-text" -> addTextOverlay(inputs.first(), output, options, onProgress)
            "flatten-pdf" -> flattenPdf(inputs.first(), output, onProgress)
            "clean-pdf" -> cleanPdf(inputs.first(), output, onProgress)
            "annotate-pdf" -> annotatePdf(inputs.first(), output, options, onProgress)
            "bookmarks-pdf" -> bookmarksPdf(inputs.first(), output, onProgress)
            "header-footer" -> headerFooterPdf(inputs.first(), output, options, onProgress)
            "permissions-pdf" -> permissionsPdf(inputs.first(), output, options, onProgress)
            "crop-pages" -> cropPages(inputs.first(), output, options, onProgress)
            "organize-pdf" -> organizePdf(inputs.first(), output, options, onProgress)
            "repair-pdfa" -> repairPdfa(inputs.first(), output, onProgress)
            "pdf-to-epub" -> pdfToEpub(inputs.first(), output, options, onProgress)
            "pdf-to-social" -> pdfToSocial(context, inputs.first(), output, options, onProgress)
            "resume-ats-check" -> resumeAtsCheck(inputs.first(), output, options, onProgress)
            "pdf-link-checker" -> pdfLinkChecker(inputs.first(), output, onProgress)
            "pdf-to-html" -> pdfToHtml(inputs.first(), output, onProgress)
            "compare-pdf" -> comparePdf(inputs, output, onProgress)
            "extract-form-data" -> extractFormData(inputs.first(), output, onProgress)
            "ocr-pdf" -> ocrPdf(context, inputs.first(), output, onProgress)
            else -> throw EngineException("${tool.name} needs the secure cloud engine. Enable server sync to process this tool.")
        }
        onProgress(100, "Finished")
        result.copy(inputBytes = inputBytes)
    }

    private fun mergePdf(inputs: List<File>, output: File, report: (Int, String) -> Unit): EngineResult {
        if (inputs.size < 2) throw EngineException("Merge needs at least two PDF files.")
        PDDocument().use { merged ->
            inputs.forEachIndexed { index, file ->
                report(10 + (index * 70 / inputs.size), "Merging ${file.name}")
                PDDocument.load(file).use { source ->
                    for (pageIndex in 0 until source.numberOfPages) {
                        merged.importPage(source.getPage(pageIndex))
                    }
                }
            }
            if (merged.numberOfPages == 0) throw EngineException("Those PDFs have no pages.")
            merged.save(output)
            return EngineResult("Merged ${inputs.size} files into ${merged.numberOfPages} pages.", merged.numberOfPages)
        }
    }

    private fun splitPdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            if (count == 0) throw EngineException("This PDF has no pages.")
            val parts = mutableListOf<File>()
            val tmpDir = File(output.parentFile, "split-${System.currentTimeMillis()}").apply { mkdirs() }
            for (i in 0 until count) {
                report(10 + (i * 70 / count), "Splitting page ${i + 1} of $count")
                PDDocument().use { part ->
                    part.importPage(doc.getPage(i))
                    val f = File(tmpDir, "${output.nameWithoutExtension}-page-${String.format(Locale.US, "%03d", i + 1)}.pdf")
                    part.save(f)
                    parts += f
                }
            }
            zipFiles(parts, output)
            tmpDir.deleteRecursively()
            return EngineResult("Split into $count single-page PDF files.", count)
        }
    }

    private fun splitPdfBySize(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val maxMb = options["max_mb"]?.toDoubleOrNull()?.coerceAtLeast(0.2) ?: 2.0
        val maxBytes = (maxMb * 1024 * 1024).toLong()
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val tmpDir = File(output.parentFile, "split-size-${System.currentTimeMillis()}").apply { mkdirs() }
            val parts = mutableListOf<File>()
            var start = 0
            var partIndex = 1
            while (start < count) {
                val remainingPages = count - start
                val estimatedPerPage = max(1L, input.length() / max(1, count))
                val pagesFit = max(1, (maxBytes / estimatedPerPage).toInt()).coerceAtMost(remainingPages)
                var end = min(count, start + pagesFit)
                var candidate: File
                while (true) {
                    candidate = File(tmpDir, "${output.nameWithoutExtension}-part-${String.format(Locale.US, "%02d", partIndex)}.pdf")
                    PDDocument().use { part ->
                        for (i in start until end) part.importPage(doc.getPage(i))
                        part.save(candidate)
                    }
                    if (candidate.length() <= maxBytes || end - start <= 1) break
                    candidate.delete()
                    end = start + max(1, (end - start) / 2)
                }
                report(10 + (start * 65 / count), "Packing part $partIndex")
                parts += candidate
                partIndex++
                start = end
            }
            zipFiles(parts, output)
            tmpDir.deleteRecursively()
            return EngineResult("Split into ${parts.size} parts under ${maxMb} MB each.", count)
        }
    }

    private fun splitOddEven(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val tmpDir = File(output.parentFile, "odd-even-${System.currentTimeMillis()}").apply { mkdirs() }
            val parts = mutableListOf<File>()
            listOf("odd" to 0, "even" to 1).forEach { (label, offset) ->
                val part = File(tmpDir, "${output.nameWithoutExtension}-$label.pdf")
                PDDocument().use { out ->
                    var pageIndex = offset
                    while (pageIndex < count) {
                        out.importPage(doc.getPage(pageIndex))
                        pageIndex += 2
                    }
                    if (out.numberOfPages > 0) {
                        out.save(part)
                        parts += part
                    }
                }
                report(if (offset == 0) 35 else 65, "Collecting $label pages")
            }
            zipFiles(parts, output)
            tmpDir.deleteRecursively()
            return EngineResult("Split $count pages into odd/even PDFs.", count)
        }
    }

    private fun removeBlankPages(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val text = PDFTextStripper().apply { startPage = 1; endPage = count }.getText(doc).trim()
            if (text.isNotEmpty()) {
                // Text-bearing pages are never blank; keep the document as-is.
                doc.save(output)
                return EngineResult("No image-only blank pages detected. Kept all $count pages.", count)
            }
            val blankFlags = BooleanArray(count)
            renderPages(input, maxWidth = 260, maxPages = count) { index, bitmap, _ ->
                val ink = inkRatio(bitmap)
                blankFlags[index] = ink < 0.0025f
                report(10 + (index * 60 / count), "Scanning page ${index + 1} for ink")
                bitmap.recycle()
            }
            PDDocument().use { out ->
                var kept = 0
                for (i in 0 until count) {
                    if (!blankFlags[i]) {
                        out.importPage(doc.getPage(i))
                        kept++
                    }
                }
                if (kept == 0) throw EngineException("Every page looked blank. Nothing was written.")
                out.save(output)
                return EngineResult("Removed ${count - kept} blank page(s); kept $kept.", kept)
            }
        }
    }

    private fun extractPages(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val spec = options["pages"].orEmpty().ifBlank { "1-${min(count, 3)}" }
            val pages = parsePageSet(spec, count)
            if (pages.isEmpty()) throw EngineException("Enter page numbers like 1-3, 5.")
            PDDocument().use { out ->
                pages.forEachIndexed { index, page ->
                    report(10 + (index * 70 / pages.size), "Copying page ${page + 1}")
                    out.importPage(doc.getPage(page))
                }
                out.save(output)
                return EngineResult("Extracted ${pages.size} page(s).", pages.size)
            }
        }
    }

    private fun rotatePdf(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val angle = (options["angle"]?.toIntOrNull() ?: 90).let { ((it % 360) + 360) % 360 }
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val targetPages = options["pages"]?.takeIf { it.isNotBlank() }?.let { parsePageSet(it, count) } ?: (0 until count).toList()
            targetPages.forEachIndexed { idx, pageIndex ->
                val page = doc.getPage(pageIndex)
                page.rotation = (page.rotation + angle) % 360
                report(10 + (idx * 70 / max(1, targetPages.size)), "Rotating page ${pageIndex + 1}")
            }
            doc.save(output)
            return EngineResult("Rotated ${targetPages.size} page(s) by $angle°.", count)
        }
    }

    private fun deletePages(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val remove = parsePageSet(options["pages"].orEmpty().ifBlank { "1" }, count).toSet()
            if (remove.size >= count) throw EngineException("Keep at least one page.")
            PDDocument().use { out ->
                var kept = 0
                for (i in 0 until count) {
                    if (i !in remove) {
                        out.importPage(doc.getPage(i))
                        kept++
                    }
                }
                report(70, "Writing $kept pages")
                out.save(output)
                return EngineResult("Deleted ${count - kept} page(s); kept $kept.", kept)
            }
        }
    }

    private fun duplicatePages(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val duplicates = parsePageSet(options["pages"].orEmpty().ifBlank { "1" }, count).toSet()
            PDDocument().use { out ->
                var total = 0
                for (i in 0 until count) {
                    out.importPage(doc.getPage(i))
                    total++
                    if (i in duplicates) {
                        out.importPage(doc.getPage(i))
                        total++
                    }
                }
                report(70, "Writing $total pages")
                out.save(output)
                return EngineResult("Duplicated ${duplicates.size} page(s) into $total pages.", total)
            }
        }
    }

    private fun reversePages(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            PDDocument().use { out ->
                for (i in count - 1 downTo 0) out.importPage(doc.getPage(i))
                report(70, "Reversing $count pages")
                out.save(output)
                return EngineResult("Reversed the order of $count pages.", count)
            }
        }
    }

    private fun addBlankPages(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val after = options["pages"].orEmpty().ifBlank { count.toString() }.let { spec ->
                if (spec.trim().equals("end", true) || spec.trim().equals("last", true)) setOf(count) else parsePageSet(spec, count)
            }
            PDDocument().use { out ->
                for (i in 0 until count) {
                    out.importPage(doc.getPage(i))
                    if ((i + 1) in after) {
                        val template = doc.getPage(i)
                        val blank = PDPage(template.mediaBox ?: PDRectangle.A4)
                        out.addPage(blank)
                    }
                }
                report(70, "Inserting blank pages")
                out.save(output)
                return EngineResult("Added ${after.size} blank page(s).", out.numberOfPages)
            }
        }
    }

    private fun compressPdf(context: Context, input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        report(15, "Rendering pages for compression")
        val tmp = File(output.parentFile, "compress-${System.currentTimeMillis()}.pdf")
        val document = PdfDocument()
        var pages = 0
        renderPages(context, input, maxWidth = 1240, quality = Bitmap.CompressFormat.JPEG, maxPages = MAX_PAGES_RENDER) { index, bitmap, _ ->
            val pageInfo = PdfDocument.PageInfo.Builder(bitmap.width, bitmap.height, index + 1).create()
            val page = document.startPage(pageInfo)
            page.canvas.drawBitmap(bitmap, 0f, 0f, null)
            document.finishPage(page)
            pages++
            report(15 + (index * 65 / max(1, pageCount(input))), "Compressing page ${index + 1}")
            bitmap.recycle()
        }
        FileOutputStream(tmp).use { document.writeTo(it) }
        document.close()
        if (tmp.length() < input.length()) {
            tmp.copyTo(output, overwrite = true)
            tmp.delete()
            val saved = ((1f - output.length().toFloat() / input.length().toFloat()) * 100).roundToInt().coerceAtLeast(0)
            return EngineResult("Compressed $pages pages, saving $saved% of the original size.", pages)
        }
        tmp.delete()
        input.copyTo(output, overwrite = true)
        return EngineResult("This PDF is already tightly compressed. Kept $pages pages unchanged.", pages)
    }

    private fun inspectPdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val info = doc.documentInformation
            val count = doc.numberOfPages
            val pagesInfo = buildString {
                for (i in 0 until min(count, 30)) {
                    val box = doc.getPage(i).mediaBox
                    appendLine("Page ${i + 1}: ${box.width.roundToInt()} × ${box.height.roundToInt()} pt · rotation ${doc.getPage(i).rotation}°")
                }
                if (count > 30) appendLine("…and ${count - 30} more pages")
            }
            val reportText = buildString {
                appendLine("FILEORA PDF INSPECTION REPORT")
                appendLine("File: ${input.name}")
                appendLine("Size: ${formatBytes(input.length())}")
                appendLine("Pages: $count")
                appendLine("PDF version: ${doc.version}")
                appendLine("Title: ${info.title.orEmpty().ifBlank { "—" }}")
                appendLine("Author: ${info.author.orEmpty().ifBlank { "—" }}")
                appendLine("Subject: ${info.subject.orEmpty().ifBlank { "—" }}")
                appendLine("Creator: ${info.creator.orEmpty().ifBlank { "—" }}")
                appendLine("Producer: ${info.producer.orEmpty().ifBlank { "—" }}")
                appendLine("Encrypted: ${doc.isEncrypted}")
                appendLine()
                appendLine("Page geometry")
                appendLine("─────────────")
                append(pagesInfo)
            }
            output.writeText(reportText)
            report(90, "Report ready")
            return EngineResult("Inspected $count pages and document metadata.", count)
        }
    }

    private fun summarizePdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val text = extractPdfText(input)
        if (text.isBlank()) throw EngineException("No selectable text found. Run OCR first.")
        val sentences = text.replace(Regex("\\s+"), " ").split(Regex("(?<=[.!?])\\s+")).filter { it.length > 30 }
        val words = Regex("[A-Za-z]{4,}").findAll(text.lowercase()).map { it.value }.toList()
        val freq = words.groupingBy { it }.eachCount()
        val ranked = sentences.mapIndexed { i, s ->
            val score = Regex("[A-Za-z]{4,}").findAll(s.lowercase()).sumOf { (freq[it.value] ?: 0).toDouble() } / (s.length + 1)
            Triple(i, s, score)
        }.sortedByDescending { it.third }.take(8).sortedBy { it.first }
        val summary = buildString {
            appendLine("Summary · ${input.name}")
            appendLine("=".repeat(40))
            appendLine()
            ranked.forEach { appendLine("• ${it.second.trim()}") }
            appendLine()
            appendLine("Generated locally from ${sentences.size} sentences.")
        }
        output.writeText(summary)
        return EngineResult("Created an extractive summary from ${sentences.size} sentences.", null)
    }

    private fun pdfToText(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val text = extractPdfText(input)
        output.writeText(text.ifBlank { "No selectable text found in this PDF." })
        report(85, "Text extracted")
        return EngineResult("Extracted ${text.length} characters of text.", pageCount(input))
    }

    private fun pdfToDocx(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val text = extractPdfText(input)
        writeDocx(text, output, report)
        return EngineResult("Created an editable Word document.", pageCount(input))
    }

    private fun pdfToImages(
        context: Context,
        input: File,
        output: File,
        format: String,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val tmpDir = File(output.parentFile, "render-${System.currentTimeMillis()}").apply { mkdirs() }
        val files = mutableListOf<File>()
        val compress = if (format == "png") Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
        val total = pageCount(input)
        renderPages(context, input, maxWidth = 1400, quality = compress, maxPages = MAX_PAGES_RENDER) { index, bitmap, _ ->
            val f = File(tmpDir, "${output.nameWithoutExtension}-page-${String.format(Locale.US, "%03d", index + 1)}.${if (format == "jpg") "jpg" else "png"}")
            FileOutputStream(f).use { bitmap.compress(compress, 88, it) }
            files += f
            report(10 + (index * 70 / max(1, min(total, MAX_PAGES_RENDER))), "Rendering page ${index + 1}")
            bitmap.recycle()
        }
        if (files.isEmpty()) throw EngineException("This PDF could not be rendered.")
        zipFiles(files, output)
        tmpDir.deleteRecursively()
        return EngineResult("Exported ${files.size} ${format.uppercase()} pages.", files.size)
    }

    private fun imagesToPdf(context: Context, inputs: List<File>, output: File, report: (Int, String) -> Unit): EngineResult {
        val document = PdfDocument()
        var pages = 0
        inputs.forEachIndexed { index, file ->
            val bitmap = decodeSampledBitmap(file, 1800) ?: return@forEachIndexed
            val info = PdfDocument.PageInfo.Builder(1240, 1754, pages + 1).create()
            val page = document.startPage(info)
            val canvas = page.canvas
            canvas.drawColor(Color.WHITE)
            val target = RectF(40f, 40f, 1200f, 1714f)
            val scale = min(target.width() / bitmap.width, target.height() / bitmap.height)
            val w = bitmap.width * scale
            val h = bitmap.height * scale
            val left = target.left + (target.width() - w) / 2f
            val top = target.top + (target.height() - h) / 2f
            canvas.drawBitmap(bitmap, null, RectF(left, top, left + w, top + h), Paint(Paint.FILTER_BITMAP_FLAG))
            document.finishPage(page)
            bitmap.recycle()
            pages++
            report(10 + (index * 70 / inputs.size), "Placing image ${index + 1} of ${inputs.size}")
        }
        if (pages == 0) throw EngineException("None of the selected images could be decoded.")
        FileOutputStream(output).use { document.writeTo(it) }
        document.close()
        return EngineResult("Created a $pages-page PDF from images.", pages)
    }

    private fun scanEnhance(context: Context, inputs: List<File>, output: File, report: (Int, String) -> Unit): EngineResult {
        val document = PdfDocument()
        var pages = 0
        inputs.forEachIndexed { index, file ->
            if (file.extension.equals("pdf", true)) {
                val tmpDir = File(output.parentFile, "scan-${System.currentTimeMillis()}").apply { mkdirs() }
                val imgs = mutableListOf<File>()
                renderPages(context, file, maxWidth = 1500, quality = Bitmap.CompressFormat.JPEG) { i, bmp, _ ->
                    val f = File(tmpDir, "p$i.jpg")
                    FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.JPEG, 90, it) }
                    imgs += f
                    bmp.recycle()
                }
                val partial = imagesToPdf(context, imgs, File(output.parentFile, "scan-part-${System.currentTimeMillis()}.pdf")) { _, _ -> }
                pages += partial.pages ?: 0
                tmpDir.deleteRecursively()
            } else {
                val bitmap = decodeSampledBitmap(file, 1600) ?: return@forEachIndexed
                val enhanced = enhanceBitmap(bitmap)
                if (enhanced !== bitmap) bitmap.recycle()
                val info = PdfDocument.PageInfo.Builder(1240, 1754, pages + 1).create()
                val page = document.startPage(info)
                page.canvas.drawColor(Color.WHITE)
                val target = RectF(36f, 36f, 1204f, 1718f)
                val scale = min(target.width() / enhanced.width, target.height() / enhanced.height)
                val left = target.left + (target.width() - enhanced.width * scale) / 2f
                val top = target.top + (target.height() - enhanced.height * scale) / 2f
                page.canvas.drawBitmap(enhanced, null, RectF(left, top, left + enhanced.width * scale, top + enhanced.height * scale), Paint(Paint.FILTER_BITMAP_FLAG))
                document.finishPage(page)
                enhanced.recycle()
                pages++
            }
            report(10 + (index * 65 / inputs.size), "Enhancing scan ${index + 1}")
        }
        if (pages == 0) throw EngineException("No scan pages could be prepared.")
        FileOutputStream(output).use { document.writeTo(it) }
        document.close()
        return EngineResult("Enhanced and packed $pages scan page(s) into a clean PDF.", pages)
    }

    private fun idCardToPdf(inputs: List<File>, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val document = PdfDocument()
        val info = PdfDocument.PageInfo.Builder(1240, 1754, 1).create()
        val page = document.startPage(info)
        val canvas = page.canvas
        canvas.drawColor(Color.WHITE)
        val card = RectF(110f, 300f, 1130f, 1320f)
        val bg = Paint().apply { color = Color.rgb(246, 248, 244) }
        canvas.drawRoundRect(card, 42f, 42f, bg)
        val photo = decodeSampledBitmap(inputs.first(), 1000)
        if (photo != null) {
            val target = RectF(180f, 430f, 620f, 1080f)
            val scale = min(target.width() / photo.width, target.height() / photo.height)
            val w = photo.width * scale; val h = photo.height * scale
            val left = target.left + (target.width() - w) / 2f; val top = target.top + (target.height() - h) / 2f
            val clip = Paint().apply { color = Color.rgb(222, 228, 219) }
            canvas.drawRoundRect(target, 26f, 26f, clip)
            canvas.save()
            canvas.clipRect(target)
            canvas.drawBitmap(photo, null, RectF(left, top, left + w, top + h), Paint(Paint.FILTER_BITMAP_FLAG))
            canvas.restore()
            photo.recycle()
        }
        val title = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(20, 28, 22); textSize = 66f; isFakeBoldText = true }
        val body = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(68, 82, 72); textSize = 43f }
        val label = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(110, 134, 94); textSize = 30f; letterSpacing = 0.12f }
        val name = options["name"].orEmpty().ifBlank { "Fileora Member" }
        canvas.drawText("ID CARD", 700f, 520f, label)
        canvas.drawText(name.take(22), 700f, 608f, title)
        canvas.drawText(options["role"].orEmpty().ifBlank { "Document Specialist" }.take(30), 700f, 682f, body)
        canvas.drawText("ID  ${options["id"].orEmpty().ifBlank { "FLR-" + (1000..9999).random() }}", 700f, 800f, body)
        canvas.drawText(options["note"].orEmpty().ifBlank { "Issued by Fileora Studio" }.take(30), 700f, 868f, body)
        val line = Paint().apply { color = Color.rgb(157, 184, 107); strokeWidth = 8f }
        canvas.drawLine(700f, 730f, 1060f, 730f, line)
        canvas.drawText("Built locally · offline PDF", 180f, 1440f, body)
        document.finishPage(page)
        FileOutputStream(output).use { document.writeTo(it) }
        document.close()
        report(85, "ID card composed")
        return EngineResult("Created a printable ID card PDF.", 1)
    }

    private fun protectPdf(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val password = options["password"].orEmpty().ifBlank { throw EngineException("Enter a password to protect this PDF.") }
        PDDocument.load(input).use { doc ->
            val permissions = AccessPermission()
            val policy = StandardProtectionPolicy(password, password, permissions).apply {
                encryptionKeyLength = 256
            }
            doc.protect(policy)
            report(70, "Encrypting with AES")
            doc.save(output)
            return EngineResult("Protected with a password.", doc.numberOfPages)
        }
    }

    private fun unlockPdf(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val password = options["password"].orEmpty()
        PDDocument.load(input, password).use { doc ->
            doc.isAllSecurityToBeRemoved = true
            report(70, "Removing security")
            doc.save(output)
            return EngineResult("Removed password protection from ${doc.numberOfPages} pages.", doc.numberOfPages)
        }
    }

    private fun convertImage(input: File, output: File, format: String, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        report(20, "Decoding image")
        var bitmap = BitmapFactory.decodeFile(input.absolutePath) ?: throw EngineException("This image could not be decoded.")
        val targetWidth = options["width"]?.trim()?.toIntOrNull()
        if (targetWidth != null && targetWidth > 0 && targetWidth != bitmap.width) {
            val ratio = targetWidth.toFloat() / bitmap.width
            val height = max(1, (bitmap.height * ratio).roundToInt())
            val scaled = Bitmap.createScaledBitmap(bitmap, targetWidth, height, true)
            if (scaled !== bitmap) bitmap.recycle()
            bitmap = scaled
        }
        val compress = when (format) {
            "jpg" -> Bitmap.CompressFormat.JPEG
            "webp" -> @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP
            else -> Bitmap.CompressFormat.PNG
        }
        val quality = when (format) {
            "jpg" -> 90
            "webp" -> options["quality"]?.toIntOrNull() ?: 85
            else -> 100
        }
        val src = if (format == "jpg" && bitmap.hasAlpha()) {
            val flat = Bitmap.createBitmap(bitmap.width, bitmap.height, Bitmap.Config.ARGB_8888)
            val c = Canvas(flat)
            c.drawColor(Color.WHITE)
            c.drawBitmap(bitmap, 0f, 0f, null)
            bitmap.recycle()
            flat
        } else bitmap
        FileOutputStream(output).use { out -> src.compress(compress, quality, out) }
        src.recycle()
        return EngineResult("Converted to ${output.extension.uppercase()} (${formatBytes(output.length())}).", 1)
    }

    private fun writeText(output: File, text: String, report: (Int, String) -> Unit): EngineResult {
        output.writeText(text.ifBlank { " " })
        report(85, "Text ready")
        return EngineResult("Saved ${text.length} characters.", null)
    }

    private fun docxToPdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val text = extractDocxText(input)
        val result = textToPdf(text, output, report)
        return result.copy(summary = "Created a readable PDF from ${input.name}.")
    }

    private fun textToPdf(text: String, output: File, report: (Int, String) -> Unit): EngineResult {
        val document = PdfDocument()
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(22, 28, 24); textSize = 28f }
        val title = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(58, 86, 68); textSize = 20f; letterSpacing = 0.1f }
        val margin = 64f
        val pageWidth = 1190
        val pageHeight = 1684
        var pageNo = 0
        val lines = mutableListOf<String>()
        val maxChars = 78
        text.replace("\r\n", "\n").split('\n').forEach { rawLine ->
            if (rawLine.length <= maxChars) lines += rawLine
            else {
                var rest = rawLine
                while (rest.length > maxChars) {
                    val cut = rest.lastIndexOf(' ', maxChars).let { if (it > 20) it else maxChars }
                    lines += rest.substring(0, cut)
                    rest = rest.substring(cut).trimStart()
                }
                if (rest.isNotEmpty()) lines += rest
            }
        }
        if (lines.isEmpty()) lines += ""
        var lineIndex = 0
        while (lineIndex < lines.size) {
            pageNo++
            val info = PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNo).create()
            val page = document.startPage(info)
            val c = page.canvas
            c.drawColor(Color.WHITE)
            c.drawText("FILEORA · LOCAL PDF", margin, 62f, title)
            var y = 118f
            var countOnPage = 0
            while (lineIndex < lines.size && y < pageHeight - 76f) {
                val line = lines[lineIndex]
                c.drawText(line, margin, y, paint)
                y += 39f
                lineIndex++
                countOnPage++
            }
            c.drawText("$pageNo", pageWidth - margin, pageHeight - 32f, title)
            document.finishPage(page)
            report(20 + (lineIndex * 60 / max(1, lines.size)), "Composing page $pageNo")
            if (countOnPage == 0) break
        }
        FileOutputStream(output).use { document.writeTo(it) }
        document.close()
        return EngineResult("Created a $pageNo-page PDF.", pageNo)
    }

    private fun extractDocxText(input: File): String {
        val xml = readZipEntry(input, "word/document.xml") ?: throw EngineException("This DOCX has no word/document.xml.")
        val out = StringBuilder()
        val paragraphs = Regex("<w:p[ >].*?</w:p>|<w:p/>", RegexOption.DOT_MATCHES_ALL).findAll(xml).toList()
        if (paragraphs.isEmpty()) {
            Regex("<w:t[^>]*>(.*?)</w:t>", RegexOption.DOT_MATCHES_ALL).findAll(xml).forEach { out.append(unescapeXml(it.groupValues[1])) }
        } else {
            paragraphs.forEach { p ->
                val line = Regex("<w:t[^>]*>(.*?)</w:t>", RegexOption.DOT_MATCHES_ALL).findAll(p.value)
                    .joinToString("") { unescapeXml(it.groupValues[1]) }
                out.appendLine(line)
            }
        }
        return out.toString().replace(Regex("\\n{3,}"), "\n\n").trim()
    }

    private fun extractPptxText(input: File): String {
        val out = StringBuilder()
        val entries = mutableListOf<Pair<String, String>>()
        ZipInputStream(input.inputStream()).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (Regex("ppt/slides/slide\\d+\\.xml").matches(entry.name)) {
                    entries += entry.name to zip.readBytes().toString(Charsets.UTF_8)
                }
            }
        }
        entries.sortedBy { Regex("(\\d+)").find(it.first)?.value?.toIntOrNull() ?: 0 }.forEachIndexed { index, (_, xml) ->
            out.appendLine("Slide ${index + 1}")
            out.appendLine("────────")
            Regex("<a:t[^>]*>(.*?)</a:t>", RegexOption.DOT_MATCHES_ALL).findAll(xml).forEach { m ->
                out.appendLine(unescapeXml(m.groupValues[1]))
            }
            out.appendLine()
        }
        return out.toString().trim().ifBlank { throw EngineException("No text was found in this presentation.") }
    }

    private fun writeDocx(text: String, output: File, report: (Int, String) -> Unit): EngineResult {
        report(30, "Building Word document")
        val paragraphs = text.replace("\r\n", "\n").split('\n').joinToString("") { line ->
            val safe = escapeXml(line)
            if (line.isBlank()) "<w:p/>" else "<w:p><w:r><w:t xml:space=\"preserve\">$safe</w:t></w:r></w:p>"
        }
        val documentXml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>$paragraphs<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>"""
        val contentTypes = """<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"""
        val rels = """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"""
        ZipOutputStream(FileOutputStream(output)).use { zip ->
            zip.putNextEntry(ZipEntry("[Content_Types].xml")); zip.write(contentTypes.toByteArray())
            zip.putNextEntry(ZipEntry("_rels/.rels")); zip.write(rels.toByteArray())
            zip.putNextEntry(ZipEntry("word/document.xml")); zip.write(documentXml.toByteArray())
            zip.closeEntry()
        }
        return EngineResult("Saved ${formatBytes(output.length())} Word document.", null)
    }

    private fun csvToXlsx(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        report(30, "Formatting spreadsheet")
        val rows = parseCsv(input.readText(Charsets.UTF_8))
        val sheet = buildString {
            append("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>""")
            rows.forEachIndexed { r, row ->
                append("<row r=\"${r + 1}\">")
                row.forEachIndexed { c, cell ->
                    val ref = "${columnName(c)}${r + 1}"
                    append("<c r=\"$ref\" t=\"inlineStr\"><is><t xml:space=\"preserve\">${escapeXml(cell)}</t></is></c>")
                }
                append("</row>")
            }
            append("</sheetData></worksheet>")
        }
        val workbook = """<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>"""
        val contentTypes = """<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"""
        val rootRels = """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"""
        val wbRels = """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"""
        ZipOutputStream(FileOutputStream(output)).use { zip ->
            zip.putNextEntry(ZipEntry("[Content_Types].xml")); zip.write(contentTypes.toByteArray())
            zip.putNextEntry(ZipEntry("_rels/.rels")); zip.write(rootRels.toByteArray())
            zip.putNextEntry(ZipEntry("xl/workbook.xml")); zip.write(workbook.toByteArray())
            zip.putNextEntry(ZipEntry("xl/_rels/workbook.xml.rels")); zip.write(wbRels.toByteArray())
            zip.putNextEntry(ZipEntry("xl/worksheets/sheet1.xml")); zip.write(sheet.toByteArray())
            zip.closeEntry()
        }
        return EngineResult("Converted ${rows.size} rows to XLSX.", null)
    }

    private fun xlsxToCsv(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        report(30, "Reading worksheet")
        val sharedXml = readZipEntry(input, "xl/sharedStrings.xml").orEmpty()
        val shared = Regex("<si[^>]*>(.*?)</si>", RegexOption.DOT_MATCHES_ALL).findAll(sharedXml).map { si ->
            Regex("<t[^>]*>(.*?)</t>", RegexOption.DOT_MATCHES_ALL).findAll(si.groupValues[1]).joinToString("") { unescapeXml(it.groupValues[1]) }
        }.toList()
        val sheetXml = readZipEntry(input, "xl/worksheets/sheet1.xml") ?: throw EngineException("This XLSX has no first worksheet.")
        val rows = Regex("<row[^>]*>(.*?)</row>", RegexOption.DOT_MATCHES_ALL).findAll(sheetXml).map { rowMatch ->
            Regex("<c([^>]*)>(.*?)</c>|<c([^>]*)/>", RegexOption.DOT_MATCHES_ALL).findAll(rowMatch.groupValues[1]).map { cell ->
                val attrs = cell.groupValues[1].ifBlank { cell.groupValues[3] }
                val body = cell.groupValues[2]
                val type = Regex("t=\"([^\"]+)\"").find(attrs)?.groupValues?.get(1)
                val raw = Regex("<v[^>]*>(.*?)</v>", RegexOption.DOT_MATCHES_ALL).find(body)?.groupValues?.get(1) ?: ""
                when (type) {
                    "s" -> shared.getOrNull(raw.toIntOrNull() ?: -1).orEmpty()
                    "inlineStr" -> Regex("<t[^>]*>(.*?)</t>", RegexOption.DOT_MATCHES_ALL).findAll(body).joinToString("") { unescapeXml(it.groupValues[1]) }
                    else -> unescapeXml(raw)
                }
            }.toList()
        }.toList()
        val csv = rows.joinToString("\n") { row -> row.joinToString(",") { csvEscape(it) } }
        output.writeText(csv)
        return EngineResult("Exported ${rows.size} rows to CSV.", null)
    }

    private fun addPageNumbers(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val start = options["start"]?.toIntOrNull() ?: 1
        val position = options["position"].orEmpty().ifBlank { "bottom-center" }
        PDDocument.load(input).use { doc ->
            val font = PDType1Font.HELVETICA
            val count = doc.numberOfPages
            for (i in 0 until count) {
                val page = doc.getPage(i)
                val box = page.mediaBox
                val label = "${start + i}"
                val width = font.getStringWidth(label) / 1000f * 11f
                val x = when {
                    position.contains("left") -> box.width - 48f
                    position.contains("right") -> 48f
                    else -> (box.width - width) / 2f
                }
                val y = if (position.startsWith("top")) box.height - 34f else 30f
                PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { stream ->
                    stream.beginText()
                    stream.setFont(font, 11f)
                    stream.newLineAtOffset(x, y)
                    stream.showText(label)
                    stream.endText()
                }
                report(10 + (i * 65 / count), "Numbering page ${i + 1}")
            }
            doc.save(output)
            return EngineResult("Added page numbers starting at $start.", count)
        }
    }

    private fun watermarkPdf(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val text = options["text"].orEmpty().ifBlank { "CONFIDENTIAL" }
        val opacity = (options["opacity"]?.toFloatOrNull() ?: 0.18f).coerceIn(0.05f, 0.8f)
        PDDocument.load(input).use { doc ->
            val font = PDType1Font.HELVETICA_BOLD
            val count = doc.numberOfPages
            for (i in 0 until count) {
                val page = doc.getPage(i)
                val box = page.mediaBox
                val size = 48f
                val w = font.getStringWidth(text) / 1000f * size
                PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { stream ->
                    stream.saveGraphicsState()
                    stream.setNonStrokingColor(0.45f, 0.5f, 0.45f)
                    stream.setGraphicsStateParameters(com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState().apply { nonStrokingAlphaConstant = opacity })
                    stream.beginText()
                    stream.setFont(font, size)
                    stream.setTextMatrix(com.tom_roush.pdfbox.util.Matrix.getRotateInstance(0.6981317, 120f, 180f))
                    stream.newLineAtOffset((box.width - w) / 2f, box.height * 0.32f)
                    stream.showText(text)
                    stream.endText()
                    stream.restoreGraphicsState()
                }
                report(10 + (i * 65 / count), "Stamping page ${i + 1}")
            }
            doc.save(output)
            return EngineResult("Watermarked $count pages.", count)
        }
    }

    private fun batesNumber(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val prefix = options["prefix"].orEmpty().ifBlank { "CASE-2026-" }
        val start = options["start"]?.toIntOrNull() ?: 1
        val digits = (options["digits"]?.toIntOrNull() ?: 4).coerceIn(1, 8)
        return addPageNumbers(input, output, mapOf("start" to start.toString(), "position" to "bottom-right"), report).let { base ->
            // Use the provided prefix via a second pass is overkill; write label prefix on top of existing numbering
            // by regenerating from source with prefix-aware stream.
            PDDocument.load(input).use { doc ->
                val font = PDType1Font.HELVETICA
                val count = doc.numberOfPages
                for (i in 0 until count) {
                    val page = doc.getPage(i)
                    val label = prefix + String.format(Locale.US, "%0${digits}d", start + i)
                    val w = font.getStringWidth(label) / 1000f * 10f
                    PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { stream ->
                        stream.beginText()
                        stream.setFont(font, 10f)
                        stream.newLineAtOffset(page.mediaBox.width - w - 42f, 26f)
                        stream.showText(label)
                        stream.endText()
                    }
                }
                doc.save(output)
                base.copy(summary = "Added Bates numbering to $count pages.", pages = count)
            }
        }
    }

    private fun addTextOverlay(input: File, output: File, options: Map<String, String>, report: (Int, String) -> Unit): EngineResult {
        val text = options["text"].orEmpty().ifBlank { "REVIEWED" }
        val position = options["position"].orEmpty().ifBlank { "bottom" }
        PDDocument.load(input).use { doc ->
            val font = PDType1Font.HELVETICA_BOLD
            val count = doc.numberOfPages
            for (i in 0 until count) {
                val page = doc.getPage(i)
                val box = page.mediaBox
                val size = 18f
                val w = font.getStringWidth(text) / 1000f * size
                val x = (box.width - w) / 2f
                val y = when (position) { "top" -> box.height - 52f; "center" -> box.height / 2f; else -> 52f }
                PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { stream ->
                    stream.beginText(); stream.setFont(font, size); stream.newLineAtOffset(x, y); stream.showText(text); stream.endText()
                }
                report(10 + (i * 65 / count), "Adding text to page ${i + 1}")
            }
            doc.save(output)
            return EngineResult("Overlaid text on $count pages.", count)
        }
    }

    private fun flattenPdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            doc.documentCatalog.acroForm?.flatten()
            report(70, "Flattening fields")
            doc.save(output)
            return EngineResult("Flattened form fields on ${doc.numberOfPages} pages.", doc.numberOfPages)
        }
    }

    private fun cleanPdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val info = doc.documentInformation
            info.title = ""; info.author = ""; info.subject = ""; info.keywords = ""; info.creator = ""; info.producer = ""
            var stripped = 0
            for (i in 0 until doc.numberOfPages) {
                val page = doc.getPage(i)
                val annotations: MutableList<PDAnnotation> = page.annotations
                stripped += annotations.size
                annotations.clear()
            }
            report(70, "Scrubbing metadata and annotations")
            doc.save(output)
            return EngineResult("Stripped metadata and $stripped annotation(s).", doc.numberOfPages)
        }
    }

    private fun headerFooterPdf(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val header = options["header"].orEmpty().trim()
        val footer = options["footer"].orEmpty().trim()
        if (header.isBlank() && footer.isBlank()) throw EngineException("Enter a header or footer line first.")
        val drawRule = options["rule"] != "no"
        PDDocument.load(input).use { doc ->
            val font = PDType1Font.HELVETICA
            val bold = PDType1Font.HELVETICA_BOLD
            val count = doc.numberOfPages
            for (i in 0 until count) {
                val page = doc.getPage(i)
                val box = page.cropBox
                val pageNo = i + 1
                fun expand(raw: String): String = raw
                    .replace("{page}", pageNo.toString())
                    .replace("{pages}", count.toString())
                    .replace("{title}", input.nameWithoutExtension)
                PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { stream ->
                    stream.setNonStrokingColor(0.31f, 0.35f, 0.33f)
                    stream.setStrokingColor(0.72f, 0.77f, 0.74f)
                    if (header.isNotBlank()) {
                        val text = safePdfText(expand(header))
                        val size = 9f
                        val width = bold.getStringWidth(text) / 1000f * size
                        stream.beginText()
                        stream.setFont(bold, size)
                        stream.newLineAtOffset(box.lowerLeftX + (box.width - width) / 2f, box.upperRightY - 26f)
                        stream.showText(text)
                        stream.endText()
                        if (drawRule) {
                            stream.setLineWidth(0.6f)
                            stream.moveTo(box.lowerLeftX + 36f, box.upperRightY - 32f)
                            stream.lineTo(box.upperRightX - 36f, box.upperRightY - 32f)
                            stream.stroke()
                        }
                    }
                    if (footer.isNotBlank()) {
                        val text = safePdfText(expand(footer))
                        val size = 9f
                        val width = font.getStringWidth(text) / 1000f * size
                        stream.beginText()
                        stream.setFont(font, size)
                        stream.newLineAtOffset(box.lowerLeftX + (box.width - width) / 2f, box.lowerLeftY + 24f)
                        stream.showText(text)
                        stream.endText()
                        if (drawRule) {
                            stream.setLineWidth(0.6f)
                            stream.moveTo(box.lowerLeftX + 36f, box.lowerLeftY + 32f)
                            stream.lineTo(box.upperRightX - 36f, box.lowerLeftY + 32f)
                            stream.stroke()
                        }
                    }
                }
                report(10 + (i * 70 / max(1, count)), "Branding page ${i + 1}")
            }
            doc.save(output)
            return EngineResult("Added header/footer to $count page(s).", count)
        }
    }

    private fun permissionsPdf(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val userPassword = options["password"].orEmpty().ifBlank { throw EngineException("Enter a password to lock this PDF.") }
        val ownerPassword = options["owner_password"].orEmpty().ifBlank { userPassword }
        val allowPrint = options["allow_print"] != "no"
        val allowCopy = options["allow_copy"] != "no"
        val allowEdit = options["allow_edit"] != "no"
        val allowAnnotate = options["allow_annotate"] != "no"
        PDDocument.load(input).use { doc ->
            val permissions = AccessPermission().apply {
                setCanPrint(allowPrint)
                setCanPrintFaithful(allowPrint)
                setCanPrintDegraded(allowPrint)
                setCanExtractContent(allowCopy)
                setCanExtractForAccessibility(allowCopy)
                setCanModify(allowEdit)
                setCanAssembleDocument(allowEdit)
                setCanFillInForm(allowEdit)
                setCanModifyAnnotations(allowAnnotate)
            }
            val policy = StandardProtectionPolicy(ownerPassword, userPassword, permissions).apply {
                encryptionKeyLength = 256
            }
            doc.protect(policy)
            report(70, "Applying AES-256 permissions")
            doc.save(output)
            val allowed = buildList {
                if (allowPrint) add("print")
                if (allowCopy) add("copy")
                if (allowEdit) add("edit")
                if (allowAnnotate) add("annotate")
            }.joinToString(", ").ifBlank { "view only" }
            return EngineResult("Locked ${doc.numberOfPages} page(s) with permissions: $allowed.", doc.numberOfPages)
        }
    }

    private fun cropPages(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val margin = (options["margin"]?.toFloatOrNull() ?: 18f).coerceIn(0f, 180f)
        if (margin <= 0f) throw EngineException("Margin must be greater than 0 points.")
        val trimMedia = options["trim_media"] == "yes"
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            val pagesSpec = options["pages"].orEmpty().trim()
            val targets = if (pagesSpec.isBlank()) (0 until count).toList() else parsePageSet(pagesSpec, count)
            if (targets.isEmpty()) throw EngineException("Enter page numbers like 1-3 or leave blank for all pages.")
            targets.forEachIndexed { idx, pageIndex ->
                val page = doc.getPage(pageIndex)
                val base = page.cropBox
                if (base.width <= margin * 2f + 18f || base.height <= margin * 2f + 18f) {
                    throw EngineException("A $margin pt margin is too large for page ${pageIndex + 1}.")
                }
                val trimmed = PDRectangle(
                    base.lowerLeftX + margin,
                    base.lowerLeftY + margin,
                    base.width - margin * 2f,
                    base.height - margin * 2f,
                )
                if (trimMedia) {
                    page.mediaBox = trimmed
                    page.cropBox = trimmed
                } else {
                    page.cropBox = trimmed
                }
                report(10 + (idx * 70 / max(1, targets.size)), "Cropping page ${pageIndex + 1}")
            }
            doc.save(output)
            return EngineResult(
                "Trimmed $margin pt margins from ${targets.size} page(s) (${if (trimMedia) "physical media box" else "visual crop box"}).",
                count,
            )
        }
    }

    private fun organizePdf(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            if (count == 0) throw EngineException("This PDF has no pages.")
            val orderSpec = options["order"].orEmpty().trim()
            val order = if (orderSpec.isBlank()) {
                (1..count).toList()
            } else {
                orderSpec.split(',').mapNotNull { it.trim().toIntOrNull() }.filter { it in 1..count }
            }
            if (order.isEmpty()) throw EngineException("Keep at least one page in the organizer.")
            val rotations = options["rotations"].orEmpty().split(',').mapNotNull { part ->
                val bits = part.split(':', limit = 2)
                val pageNo = bits.getOrNull(0)?.trim()?.toIntOrNull()
                val delta = bits.getOrNull(1)?.trim()?.toIntOrNull()
                if (pageNo != null && delta != null) pageNo to delta else null
            }.toMap()
            PDDocument().use { out ->
                order.forEachIndexed { index, pageNo ->
                    out.importPage(doc.getPage(pageNo - 1))
                    val imported = out.getPage(index)
                    val delta = (rotations[pageNo] ?: 0) % 360
                    if (delta != 0) {
                        imported.rotation = ((imported.rotation + delta) % 360 + 360) % 360
                    }
                    report(10 + (index * 70 / max(1, order.size)), "Placing source page $pageNo at position ${index + 1}")
                }
                out.save(output)
                val rotatedCount = order.count { (rotations[it] ?: 0) % 360 != 0 }
                val note = if (rotatedCount > 0) " · $rotatedCount rotated" else ""
                return EngineResult("Organized ${order.size} page(s) in the visual order$note.", order.size)
            }
        }
    }

    private fun bookmarksPdf(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            if (count == 0) throw EngineException("This PDF has no pages.")
            val outline = PDDocumentOutline()
            doc.documentCatalog.documentOutline = outline
            for (i in 0 until count) {
                val stripper = PDFTextStripper().apply {
                    startPage = i + 1
                    endPage = i + 1
                    sortByPosition = true
                }
                val pageText = runCatching { stripper.getText(doc) }.getOrDefault("")
                val title = pageText.lines()
                    .map { it.trim().replace(Regex("\\s+"), " ") }
                    .firstOrNull { it.length >= 3 }
                    ?.take(72)
                    ?: "Page ${i + 1}"
                val item = PDOutlineItem()
                item.setTitle("${i + 1}. $title")
                item.setDestination(doc.getPage(i))
                outline.addLast(item)
                report(10 + (i * 70 / max(1, count)), "Indexing page ${i + 1}")
            }
            outline.openNode()
            doc.save(output)
            return EngineResult("Built $count clickable bookmark(s) from page text.", count)
        }
    }

    private fun annotatePdf(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val query = options["text"].orEmpty().trim()
        if (query.isBlank()) throw EngineException("Enter the word or phrase to mark.")
        val style = options["style"].orEmpty().ifBlank { "highlight" }.lowercase()
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            var hits = 0
            for (pageIndex in 0 until count) {
                val page = doc.getPage(pageIndex)
                val boxes = mutableListOf<FloatArray>()
                val stripper = object : PDFTextStripper() {
                    override fun writeString(text: String, textPositions: MutableList<TextPosition>) {
                        val joined = textPositions.joinToString("") { it.unicode.orEmpty() }
                        if (joined.isBlank()) return
                        var from = 0
                        while (true) {
                            val at = joined.indexOf(query, from, ignoreCase = true)
                            if (at < 0) break
                            var pos = 0
                            var startTp: TextPosition? = null
                            var endTp: TextPosition? = null
                            for (tp in textPositions) {
                                val part = tp.unicode.orEmpty()
                                val start = pos
                                val end = pos + part.length
                                pos = end
                                if (part.isEmpty()) continue
                                if (end > at && start < at + query.length) {
                                    if (startTp == null) startTp = tp
                                    endTp = tp
                                }
                            }
                            val first = startTp
                            val last = endTp
                            if (first != null && last != null) {
                                val x1 = first.xDirAdj
                                val x2 = last.xDirAdj + last.widthDirAdj
                                val top = min(first.yDirAdj, last.yDirAdj)
                                val bottom = max(first.yDirAdj + first.heightDir, last.yDirAdj + last.heightDir)
                                val boxHeight = (bottom - top).coerceAtLeast(6f)
                                boxes += floatArrayOf(x1, top, (x2 - x1).coerceAtLeast(4f), boxHeight)
                            }
                            from = at + query.length
                        }
                    }
                }
                stripper.startPage = pageIndex + 1
                stripper.endPage = pageIndex + 1
                stripper.sortByPosition = true
                stripper.getText(doc)
                if (boxes.isNotEmpty()) {
                    val pageHeight = page.cropBox.height
                    PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { stream ->
                        boxes.forEach { b ->
                            val x = b[0]
                            val w = b[2]
                            val rectY = pageHeight - b[1] - b[3]
                            val h = b[3]
                            when (style) {
                                "underline" -> {
                                    stream.setStrokingColor(0.96f, 0.55f, 0.20f)
                                    stream.setLineWidth(1.3f)
                                    stream.moveTo(x, rectY - 1.5f)
                                    stream.lineTo(x + w, rectY - 1.5f)
                                    stream.stroke()
                                }
                                "strikethrough", "strike" -> {
                                    stream.setStrokingColor(0.84f, 0.28f, 0.30f)
                                    stream.setLineWidth(1.2f)
                                    val midY = rectY + h * 0.42f
                                    stream.moveTo(x, midY)
                                    stream.lineTo(x + w, midY)
                                    stream.stroke()
                                }
                                else -> {
                                    stream.saveGraphicsState()
                                    stream.setGraphicsStateParameters(
                                        com.tom_roush.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState().apply {
                                            nonStrokingAlphaConstant = 0.40f
                                        }
                                    )
                                    stream.setNonStrokingColor(1f, 0.87f, 0.22f)
                                    stream.addRect(x - 1f, rectY - 1f, w + 2f, h + 2f)
                                    stream.fill()
                                    stream.restoreGraphicsState()
                                }
                            }
                        }
                    }
                    hits += boxes.size
                }
                report(10 + (pageIndex * 65 / max(1, count)), "Marking page ${pageIndex + 1}")
            }
            if (hits == 0) throw EngineException("No matches for \"$query\" were found in this PDF.")
            doc.save(output)
            return EngineResult("Marked $hits match(es) with $style across $count page(s).", count)
        }
    }

    private fun repairPdfa(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        return try {
            PDDocument.load(input).use { doc ->
                val count = doc.numberOfPages
                if (count == 0) throw EngineException("This PDF has no pages to rebuild.")
                val info = doc.documentInformation
                val keptTitle = info.title?.trim().orEmpty()
                info.title = keptTitle.ifBlank { input.nameWithoutExtension }
                info.author = ""
                info.subject = ""
                info.keywords = ""
                info.creator = ""
                info.producer = "Fileora Studio"
                report(55, "Rebuilding document structure")
                doc.save(output)
                EngineResult("Rebuilt $count-page PDF with clean metadata and structure.", count)
            }
        } catch (e: EngineException) {
            throw e
        } catch (e: Exception) {
            throw EngineException("This PDF is too damaged to rebuild on-device. Try the secure cloud repair engine.")
        }
    }

    private fun pdfToEpub(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val title = options["title"].orEmpty().ifBlank { input.nameWithoutExtension }
        val author = options["author"].orEmpty().ifBlank { "Fileora Studio" }
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            if (count == 0) throw EngineException("This PDF has no pages.")
            val chapterTexts = (0 until count).map { i ->
                val stripper = PDFTextStripper().apply {
                    startPage = i + 1
                    endPage = i + 1
                    sortByPosition = true
                }
                runCatching { stripper.getText(doc).trim() }.getOrDefault("")
            }
            if (chapterTexts.all { it.isBlank() }) {
                throw EngineException("No selectable text was found. Run OCR PDF first, then convert to EPUB.")
            }
            val chapters = chapterTexts.mapIndexed { index, text ->
                val paragraphs = text.split(Regex("\\n\\s*\\n|\\n")).map { it.trim() }.filter { it.isNotEmpty() }
                    .joinToString("\n") { "<p>${escapeXml(it)}</p>" }
                    .ifBlank { "<p><em>This page has no selectable text.</em></p>" }
                Triple(index + 1, "Page ${index + 1}", paragraphs)
            }
            val bookId = "urn:uuid:${java.util.UUID.nameUUIDFromBytes((title + input.length()).toByteArray())}"
            val modified = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(Date())
            val manifestChapters = chapters.joinToString("\n") { (n, _, _) ->
                """    <item id="chap$n" href="chapter-$n.xhtml" media-type="application/xhtml+xml"/>"""
            }
            val spine = chapters.joinToString("\n") { (n, _, _) -> """    <itemref idref="chap$n"/>""" }
            val navItems = chapters.joinToString("\n") { (n, label, _) ->
                """      <li><a href="chapter-$n.xhtml">$label</a></li>"""
            }
            val contentOpf = """<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">$bookId</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">$modified</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
$manifestChapters
  </manifest>
  <spine>
$spine
  </spine>
</package>"""
            val navXhtml = """<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><meta charset="utf-8"/><title>Contents</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>
$navItems
</ol></nav></body></html>"""
            val css = """body{font-family:Georgia,"Times New Roman",serif;line-height:1.65;margin:0 auto;padding:24px;max-width:38em;color:#1c241e}h1{font-family:system-ui,sans-serif;font-size:1.5em;margin:0 0 1.2em;color:#3a5644}p{margin:0 0 1.05em}"""
            val container = """<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>"""
            ZipOutputStream(FileOutputStream(output)).use { zip ->
                val mimeBytes = "application/epub+zip".toByteArray(Charsets.US_ASCII)
                val mimeEntry = ZipEntry("mimetype").apply {
                    method = ZipEntry.STORED
                    size = mimeBytes.size.toLong()
                    compressedSize = mimeBytes.size.toLong()
                    crc = CRC32().apply { update(mimeBytes) }.value
                }
                zip.putNextEntry(mimeEntry)
                zip.write(mimeBytes)
                zip.closeEntry()
                fun put(name: String, body: String) {
                    zip.putNextEntry(ZipEntry(name))
                    zip.write(body.toByteArray(Charsets.UTF_8))
                    zip.closeEntry()
                }
                put("META-INF/container.xml", container)
                put("OEBPS/content.opf", contentOpf)
                put("OEBPS/nav.xhtml", navXhtml)
                put("OEBPS/style.css", css)
                chapters.forEach { (n, label, body) ->
                    val chapterXhtml = """<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head><meta charset="utf-8"/><title>${escapeXml(label)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body><h1>${escapeXml(label)}</h1>
$body
</body></html>"""
                    put("OEBPS/chapter-$n.xhtml", chapterXhtml)
                    report(20 + (n * 60 / max(1, chapters.size)), "Packing chapter $n")
                }
            }
            return EngineResult("Created a reflowable EPUB with ${chapters.size} chapter(s).", count)
        }
    }

    private fun pdfToSocial(
        context: Context,
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val format = options["format"].orEmpty().ifBlank { "post" }.lowercase()
        val (targetWidth, targetHeight, label) = when (format) {
            "story" -> Triple(1080, 1920, "story")
            "banner" -> Triple(1200, 628, "banner")
            else -> Triple(1080, 1080, "post")
        }
        val maxPages = 12
        val tmpDir = File(output.parentFile, "social-${System.currentTimeMillis()}").apply { mkdirs() }
        val files = mutableListOf<File>()
        val total = min(pageCount(input), maxPages)
        renderPages(context, input, maxWidth = max(targetWidth, targetHeight), quality = Bitmap.CompressFormat.JPEG, maxPages = maxPages) { index, bitmap, _ ->
            val canvas = Bitmap.createBitmap(targetWidth, targetHeight, Bitmap.Config.ARGB_8888)
            val c = Canvas(canvas)
            c.drawColor(Color.rgb(14, 18, 15))
            val pad = min(targetWidth, targetHeight) * 0.055f
            val availableW = targetWidth - pad * 2f
            val availableH = targetHeight - pad * 2f - targetHeight * 0.035f
            val scale = min(availableW / bitmap.width, availableH / bitmap.height)
            val drawW = bitmap.width * scale
            val drawH = bitmap.height * scale
            val left = (targetWidth - drawW) / 2f
            val top = pad + (availableH - drawH) / 2f
            val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(90, 0, 0, 0) }
            c.drawRoundRect(RectF(left + 10f, top + 14f, left + drawW + 10f, top + drawH + 14f), 22f, 22f, shadow)
            c.drawBitmap(bitmap, null, RectF(left, top, left + drawW, top + drawH), Paint(Paint.FILTER_BITMAP_FLAG))
            val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(205, 235, 240, 236)
                textSize = targetWidth * 0.026f
                letterSpacing = 0.14f
                isFakeBoldText = true
            }
            c.drawText("FILEORA · ${label.uppercase(Locale.US)}", pad, targetHeight - pad * 0.55f, labelPaint)
            val pagePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(170, 235, 240, 236)
                textSize = targetWidth * 0.024f
                letterSpacing = 0.08f
                textAlign = Paint.Align.RIGHT
            }
            c.drawText("${index + 1} / $total", targetWidth - pad, targetHeight - pad * 0.55f, pagePaint)
            val file = File(tmpDir, "${output.nameWithoutExtension}-${label}-${String.format(Locale.US, "%03d", index + 1)}.jpg")
            FileOutputStream(file).use { canvas.compress(Bitmap.CompressFormat.JPEG, 90, it) }
            canvas.recycle()
            bitmap.recycle()
            files += file
            report(10 + (index * 70 / max(1, total)), "Composing ${label} image ${index + 1}")
        }
        if (files.isEmpty()) throw EngineException("This PDF could not be rendered for social export.")
        zipFiles(files, output)
        tmpDir.deleteRecursively()
        return EngineResult("Exported ${files.size} $label image(s) at ${targetWidth}×${targetHeight}.", files.size)
    }

    private fun resumeAtsCheck(
        input: File,
        output: File,
        options: Map<String, String>,
        report: (Int, String) -> Unit,
    ): EngineResult {
        val isDocx = input.extension.equals("docx", true)
        val text = if (isDocx) extractDocxText(input) else extractPdfText(input)
        if (text.isBlank()) throw EngineException("No selectable text found. Export a text-based resume or run OCR first.")
        val docxXml = if (isDocx) readZipEntry(input, "word/document.xml").orEmpty() else ""
        val lower = text.lowercase()
        val emailRegex = Regex("[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}")
        val phoneRegex = Regex("(?<!\\d)(?:\\+?\\d[\\d\\s().\\-]{7,}\\d)(?!\\d)")
        val urlRegex = Regex("(?i)(linkedin\\.com|github\\.com|portfolio|behance\\.net|dribbble\\.com)")
        val dateRegex = Regex("(?i)(?:\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+)?\\b(?:19|20)\\d{2}\\b")
        val metricRegex = Regex("(?:\\d+\\s?%|\\$\\s?\\d[\\d,.]*|\\b\\d[\\d,.]*\\+?\\s+(?:users|clients|projects|people|hours|days|weeks|months|sales|revenue|records|tickets))", RegexOption.IGNORE_CASE)
        val actionVerbs = listOf(
            "led", "managed", "built", "designed", "developed", "launched", "improved", "reduced", "increased",
            "delivered", "created", "automated", "optimized", "streamlined", "coordinated", "implemented", "owned",
        )
        val words = Regex("[A-Za-z][A-Za-z'\\-]+").findAll(text).map { it.value }.toList()
        val wordCount = words.size
        val sectionAliases = linkedMapOf(
            "Summary" to listOf("summary", "profile", "objective", "about me"),
            "Experience" to listOf("experience", "employment", "work history", "professional background"),
            "Education" to listOf("education", "academic background", "qualifications"),
            "Skills" to listOf("skills", "technical skills", "core competencies", "tools"),
            "Projects" to listOf("projects", "portfolio", "selected work"),
        )
        val foundSections = sectionAliases.filterValues { aliases -> aliases.any { lower.contains(it) } }.keys.toList()
        val hasEmail = emailRegex.containsMatchIn(text)
        val hasPhone = phoneRegex.findAll(text).any { match ->
            val digits = match.value.count { it.isDigit() }
            digits in 10..15 || (match.value.trimStart().startsWith("+") && digits in 8..15)
        }
        val hasLink = urlRegex.containsMatchIn(text)
        val hasDates = dateRegex.findAll(text).count() >= 2
        val hasMetrics = metricRegex.findAll(text).count() >= 2
        val hasActionVerbs = actionVerbs.count { Regex("\\b${Regex.escape(it)}\\b", RegexOption.IGNORE_CASE).containsMatchIn(text) } >= 4
        val goodLength = wordCount in 220..1100
        val hasTable = docxXml.contains("<w:tbl")
        val checks = listOf(
            Triple("Contact email", hasEmail, "Add a professional email near the top."),
            Triple("Phone number", hasPhone, "Add a phone number with country code."),
            Triple("Portfolio / LinkedIn link", hasLink, "Add a LinkedIn, GitHub or portfolio URL."),
            Triple("Summary section", "Summary" in foundSections, "Add a 2–3 line professional summary."),
            Triple("Experience section", "Experience" in foundSections, "Add a clearly titled Experience section."),
            Triple("Education section", "Education" in foundSections, "Add an Education section."),
            Triple("Skills section", "Skills" in foundSections, "Add a searchable Skills section."),
            Triple("Chronology dates", hasDates, "Include start/end years for roles and education."),
            Triple("Quantified achievements", hasMetrics, "Add 2+ measurable results (%, $, counts)."),
            Triple("Strong action verbs", hasActionVerbs, "Start bullets with verbs like Led, Built or Reduced."),
            Triple("Readable length", goodLength, "Aim for roughly 1–2 pages (220–1100 words)."),
            Triple("Simple layout (no tables)", !hasTable, "Tables can confuse older ATS parsers — use plain paragraphs."),
        )
        val passed = checks.count { it.second }
        val score = (passed * 100f / checks.size).roundToInt()
        val requestedKeywords = options["keywords"].orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val keywordRows = requestedKeywords.map { kw -> kw to Regex("(?i)\\b${Regex.escape(kw)}\\b").containsMatchIn(text) }
        val stopwords = setOf("the", "and", "for", "with", "that", "this", "from", "your", "have", "has", "was", "were", "are", "you", "our", "their", "they", "will", "into", "over", "than", "then", "also", "using", "used", "per", "across", "within", "role", "work", "team", "years", "year", "including", "more", "most", "such")
        val topTerms = words.map { it.lowercase() }.filter { it.length >= 4 && it !in stopwords }
            .groupingBy { it }.eachCount().entries.sortedByDescending { it.value }.take(12)
        val htmlRows = checks.joinToString("\n") { (label, ok, hint) ->
            """<tr><td>${escapeXml(label)}</td><td class="${if (ok) "pass" else "fail"}">${if (ok) "PASS" else "MISSING"}</td><td>${escapeXml(if (ok) "Detected in your resume." else hint)}</td></tr>"""
        }
        val keywordHtml = if (keywordRows.isEmpty()) "<p>No target keywords supplied. Add comma-separated keywords for coverage analysis.</p>"
        else keywordRows.joinToString("") { (kw, found) ->
            """<li class="${if (found) "pass" else "fail"}">${escapeXml(kw)} — ${if (found) "found" else "missing"}</li>"""
        }.let { "<ul>$it</ul>" }
        val html = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ATS report — ${escapeXml(input.name)}</title><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:32px auto;padding:0 18px;color:#17201a;background:#f6f8f4}h1{margin:0 0 4px;font-size:26px}.score{font-size:52px;font-weight:700;color:#3a5644;margin:18px 0 4px}table{width:100%;border-collapse:collapse;margin:18px 0}td,th{padding:10px 8px;border-bottom:1px solid #d9e0d7;text-align:left;font-size:14px}.pass{color:#2f7d4f;font-weight:600}.fail{color:#b3432f;font-weight:600}ul{columns:2;padding-left:20px}small{color:#5c6a61}</style></head><body><h1>ATS readiness report</h1><small>${escapeXml(input.name)} · $wordCount words · generated on-device by Fileora</small><div class="score">$score%</div><p>$passed of ${checks.size} checks passed. This is an explainable heuristic check, not a guarantee of any specific ATS result.</p><h2>Checks</h2><table><tr><th>Check</th><th>Result</th><th>Detail</th></tr>$htmlRows</table><h2>Target keyword coverage</h2>$keywordHtml<h2>Most frequent resume terms</h2><p>${topTerms.joinToString(", ") { "${escapeXml(it.key)} (${it.value})" }}</p></body></html>"""
        val json = buildString {
            append("{")
            append("\"file\":\"${jsonEscape(input.name)}\",")
            append("\"score\":$score,")
            append("\"passed\":$passed,\"total\":${checks.size},")
            append("\"wordCount\":$wordCount,")
            append("\"checks\":[")
            append(checks.joinToString(",") { (label, ok, hint) ->
                "{\"name\":\"${jsonEscape(label)}\",\"passed\":$ok,\"hint\":\"${jsonEscape(hint)}\"}"
            })
            append("],\"keywords\":[")
            append(keywordRows.joinToString(",") { (kw, found) ->
                "{\"keyword\":\"${jsonEscape(kw)}\",\"found\":$found}"
            })
            append("]}")
        }
        val tmpDir = File(output.parentFile, "ats-${System.currentTimeMillis()}").apply { mkdirs() }
        val reportFile = File(tmpDir, "ats-report.html").apply { writeText(html) }
        val jsonFile = File(tmpDir, "ats-report.json").apply { writeText(json) }
        val textFile = File(tmpDir, "resume-text.txt").apply { writeText(text) }
        zipFiles(listOf(reportFile, jsonFile, textFile), output)
        tmpDir.deleteRecursively()
        report(85, "Writing ATS report")
        return EngineResult("ATS check: $passed/${checks.size} checks passed ($score%).", null)
    }

    private fun pdfLinkChecker(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val rows = mutableListOf(listOf("Page", "Link type", "Target", "Status", "Label"))
        val seen = mutableSetOf<String>()
        PDDocument.load(input).use { doc ->
            val count = doc.numberOfPages
            for (i in 0 until count) {
                val page = doc.getPage(i)
                runCatching { page.annotations }.getOrDefault(emptyList()).forEach { ann ->
                    if (ann is PDAnnotationLink) {
                        val action = ann.action
                        val uri = (action as? PDActionURI)?.uri
                        val target = uri ?: runCatching { ann.destination?.toString() }.getOrNull() ?: "(internal link)"
                        val status = when {
                            uri != null && !Regex("^(https?://|mailto:|tel:)", RegexOption.IGNORE_CASE).containsMatchIn(uri) -> "Check URL scheme"
                            uri != null && !seen.add(uri) -> "Duplicate link"
                            uri != null -> { seen.add(uri); "Valid format" }
                            else -> "Internal destination"
                        }
                        val label = runCatching { ann.contents }.getOrNull()?.take(60).orEmpty()
                        rows += listOf((i + 1).toString(), if (uri != null) "Web / URI" else "Internal", target, status, label)
                    }
                }
                report(10 + (i * 65 / max(1, count)), "Reading links on page ${i + 1}")
            }
        }
        if (rows.size == 1) {
            rows += listOf("—", "No hyperlinks", "No clickable link annotations found in this PDF.", "—", "—")
        }
        writeXlsx(rows, output, "PDF links")
        val links = rows.size - 1
        return EngineResult("Inventoried $links link(s) with format and duplicate checks.", null)
    }

    private fun writeXlsx(rows: List<List<String>>, output: File, sheetName: String) {
        val sheet = buildString {
            append("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>""")
            rows.forEachIndexed { r, row ->
                append("<row r=\"${r + 1}\">")
                row.forEachIndexed { c, cell ->
                    val ref = "${columnName(c)}${r + 1}"
                    append("<c r=\"$ref\" t=\"inlineStr\"><is><t xml:space=\"preserve\">${escapeXml(cell)}</t></is></c>")
                }
                append("</row>")
            }
            append("</sheetData></worksheet>")
        }
        val safeSheet = escapeXml(sheetName.ifBlank { "Sheet1" }).take(28)
        val workbook = """<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="$safeSheet" sheetId="1" r:id="rId1"/></sheets></workbook>"""
        val contentTypes = """<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"""
        val rootRels = """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"""
        val wbRels = """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"""
        ZipOutputStream(FileOutputStream(output)).use { zip ->
            zip.putNextEntry(ZipEntry("[Content_Types].xml")); zip.write(contentTypes.toByteArray())
            zip.putNextEntry(ZipEntry("_rels/.rels")); zip.write(rootRels.toByteArray())
            zip.putNextEntry(ZipEntry("xl/workbook.xml")); zip.write(workbook.toByteArray())
            zip.putNextEntry(ZipEntry("xl/_rels/workbook.xml.rels")); zip.write(wbRels.toByteArray())
            zip.putNextEntry(ZipEntry("xl/worksheets/sheet1.xml")); zip.write(sheet.toByteArray())
            zip.closeEntry()
        }
    }

    private fun safePdfText(raw: String): String = raw.map { ch ->
        if (ch.code in 32..255) ch else '?'
    }.joinToString("")

    private fun jsonEscape(text: String): String = text
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "\\n")
        .replace("\r", "\\r")
        .replace("\t", "\\t")

    private fun pdfToHtml(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val text = extractPdfText(input)
        val body = text.split(Regex("\\n{2,}")).joinToString("\n") { "<p>${escapeXml(it.trim()).replace("\n", "<br/>")}</p>" }
        val html = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(input.nameWithoutExtension)}</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.65;color:#17201a;background:#f6f8f4}p{margin:0 0 1.1em}</style></head><body>$body</body></html>"""
        output.writeText(html)
        report(85, "HTML ready")
        return EngineResult("Exported clean HTML (${text.length} characters).", pageCount(input))
    }

    private fun comparePdf(inputs: List<File>, output: File, report: (Int, String) -> Unit): EngineResult {
        if (inputs.size < 2) throw EngineException("Choose two PDFs to compare.")
        val a = extractPdfText(inputs[0]).lines()
        val b = extractPdfText(inputs[1]).lines()
        val maxLines = max(a.size, b.size).coerceAtMost(4000)
        val diff = StringBuilder()
        var changes = 0
        for (i in 0 until maxLines) {
            val left = a.getOrNull(i).orEmpty()
            val right = b.getOrNull(i).orEmpty()
            if (left != right) {
                changes++
                diff.append("<tr><td>${i + 1}</td><td class=\"del\">${escapeXml(left)}</td><td class=\"add\">${escapeXml(right)}</td></tr>")
            }
        }
        val html = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Comparison</title><style>body{font-family:system-ui,sans-serif;padding:24px;background:#f6f8f4;color:#17201a}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #d8dfd6;padding:8px;vertical-align:top;text-align:left}.del{background:#fbe4e0}.add{background:#e5f2dc}</style></head><body><h1>PDF comparison</h1><p>${inputs[0].name} ↔ ${inputs[1].name} · $changes differing line(s)</p><table><tr><th>#</th><th>${escapeXml(inputs[0].name)}</th><th>${escapeXml(inputs[1].name)}</th></tr>$diff</table></body></html>"""
        output.writeText(html)
        report(85, "Comparison report ready")
        return EngineResult("Compared documents: $changes differing line(s).", pageCount(inputs[0]))
    }

    private fun extractFormData(input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        PDDocument.load(input).use { doc ->
            val fields = doc.documentCatalog.acroForm?.fieldTree?.toList().orEmpty()
            val csv = buildString {
                appendLine("field,value,type")
                fields.forEach { field ->
                    val type = field.javaClass.simpleName
                    val value: String = runCatching {
                        val raw: Any? = when (field) {
                            is com.tom_roush.pdfbox.pdmodel.interactive.form.PDTextField -> field.value
                            is com.tom_roush.pdfbox.pdmodel.interactive.form.PDCheckBox -> field.isChecked
                            is com.tom_roush.pdfbox.pdmodel.interactive.form.PDComboBox -> field.value
                            is com.tom_roush.pdfbox.pdmodel.interactive.form.PDListBox -> field.value?.joinToString("; ")
                            else -> field.partialName
                        }
                        raw?.toString() ?: ""
                    }.getOrDefault("")
                    appendLine("${csvEscape(field.partialName ?: "")},${csvEscape(value)},$type")
                }
            }
            output.writeText(csv)
            return EngineResult("Exported ${fields.size} form field(s).", doc.numberOfPages)
        }
    }

    private suspend fun ocrPdf(context: Context, input: File, output: File, report: (Int, String) -> Unit): EngineResult {
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        val texts = mutableListOf<String>()
        try {
            if (input.extension.equals("pdf", true)) {
                val total = pageCount(input)
                renderPages(context, input, maxWidth = 1500, quality = Bitmap.CompressFormat.JPEG, maxPages = 12) { index, bitmap, _ ->
                    report(10 + (index * 60 / max(1, min(total, 12))), "OCR page ${index + 1}")
                    val image = InputImage.fromBitmap(bitmap, 0)
                    val result = Tasks.await(recognizer.process(image))
                    texts += "Page ${index + 1}\n────────\n${result.text}"
                    bitmap.recycle()
                }
            } else {
                val bitmap = decodeSampledBitmap(input, 1800) ?: throw EngineException("This image could not be decoded for OCR.")
                report(30, "Recognising text")
                val result = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)))
                texts += result.text.ifBlank { "No readable text found." }
                bitmap.recycle()
            }
        } finally {
            runCatching { recognizer.close() }
        }
        val combined = texts.joinToString("\n\n")
        if (combined.isBlank()) throw EngineException("No readable text was found.")
        report(80, "Building searchable text PDF")
        return textToPdf(combined, output, report).copy(summary = "OCR extracted ${combined.length} characters.", pages = texts.size)
    }

    // ---------------------------------------------------------------- helpers

    private fun extractPdfText(input: File): String {
        PDDocument.load(input).use { doc ->
            val stripper = PDFTextStripper()
            stripper.sortByPosition = true
            return stripper.getText(doc).trim()
        }
    }

    private fun pageCount(input: File): Int = try {
        PDDocument.load(input).use { it.numberOfPages }
    } catch (_: Exception) {
        0
    }

    private fun renderPages(
        context: Context,
        input: File,
        maxWidth: Int,
        quality: Bitmap.CompressFormat = Bitmap.CompressFormat.JPEG,
        maxPages: Int = MAX_PAGES_RENDER,
        onPage: (Int, Bitmap, Int) -> Unit,
    ) {
        val pfd = ParcelFileDescriptor.open(input, ParcelFileDescriptor.MODE_READ_ONLY)
        try {
            val renderer = PdfRenderer(pfd)
            try {
                val count = min(renderer.pageCount, maxPages)
                for (i in 0 until count) {
                    val page = renderer.openPage(i)
                    val scale = maxWidth.toFloat() / page.width.toFloat()
                    val width = maxWidth.coerceAtLeast(1)
                    val height = max(1, (page.height * scale).roundToInt())
                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    page.close()
                    onPage(i, bitmap, count)
                }
            } finally {
                renderer.close()
            }
        } finally {
            pfd.close()
        }
    }

    private fun renderPages(
        input: File,
        maxWidth: Int,
        maxPages: Int,
        onPage: (Int, Bitmap, Int) -> Unit,
    ) {
        val pfd = ParcelFileDescriptor.open(input, ParcelFileDescriptor.MODE_READ_ONLY)
        try {
            val renderer = PdfRenderer(pfd)
            try {
                val count = min(renderer.pageCount, maxPages)
                for (i in 0 until count) {
                    val page = renderer.openPage(i)
                    val scale = maxWidth.toFloat() / page.width.toFloat()
                    val width = maxWidth.coerceAtLeast(1)
                    val height = max(1, (page.height * scale).roundToInt())
                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    page.close()
                    onPage(i, bitmap, count)
                }
            } finally { renderer.close() }
        } finally { pfd.close() }
    }

    private fun inkRatio(bitmap: Bitmap): Float {
        var dark = 0
        var total = 0
        val stepX = max(1, bitmap.width / 60)
        val stepY = max(1, bitmap.height / 80)
        var y = 0
        while (y < bitmap.height) {
            var x = 0
            while (x < bitmap.width) {
                val pixel = bitmap.getPixel(x, y)
                val lum = (Color.red(pixel) * 0.299f + Color.green(pixel) * 0.587f + Color.blue(pixel) * 0.114f)
                if (lum < 232f) dark++
                total++
                x += stepX
            }
            y += stepY
        }
        return if (total == 0) 0f else dark.toFloat() / total.toFloat()
    }

    private fun enhanceBitmap(source: Bitmap): Bitmap {
        val width = source.width
        val height = source.height
        val pixels = IntArray(width * height)
        source.getPixels(pixels, 0, width, 0, 0, width, height)
        for (i in pixels.indices) {
            val p = pixels[i]
            val gray = (Color.red(p) * 0.299f + Color.green(p) * 0.587f + Color.blue(p) * 0.114f)
            val boosted = (((gray - 128f) * 1.35f) + 150f).coerceIn(0f, 255f)
            val clean = if (boosted > 232f) 255 else if (boosted < 72f) 22 else (boosted * 0.86f + 30f).toInt().coerceIn(0, 255)
            pixels[i] = Color.rgb(clean, clean, clean)
        }
        val out = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        out.setPixels(pixels, 0, width, 0, 0, width, height)
        return out
    }

    private fun decodeSampledBitmap(file: File, maxWidth: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / sample > maxWidth * 1.4) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        return BitmapFactory.decodeFile(file.absolutePath, opts)
    }

    private fun parsePageSet(spec: String, count: Int): List<Int> {
        val result = LinkedHashSet<Int>()
        spec.split(',').forEach { rawPart ->
            val part = rawPart.trim()
            if (part.isEmpty()) return@forEach
            if (part.contains('-')) {
                val (a, b) = part.split('-', limit = 2)
                val start = a.trim().toIntOrNull() ?: return@forEach
                val end = b.trim().toIntOrNull() ?: start
                for (p in min(start, end)..max(start, end)) if (p in 1..count) result += p - 1
            } else {
                val p = part.toIntOrNull() ?: return@forEach
                if (p in 1..count) result += p - 1
            }
        }
        return result.toList().sorted()
    }

    private fun zipFiles(files: List<File>, output: File) {
        ZipOutputStream(FileOutputStream(output)).use { zip ->
            files.forEach { file ->
                zip.putNextEntry(ZipEntry(file.name))
                file.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
        }
    }

    private fun readZipEntry(file: File, name: String): String? {
        ZipInputStream(file.inputStream()).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.name.equals(name, ignoreCase = true)) return zip.readBytes().toString(Charsets.UTF_8)
            }
        }
        return null
    }

    private fun parseCsv(text: String): List<List<String>> {
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val cell = StringBuilder()
        var inQuotes = false
        var i = 0
        while (i < text.length) {
            val ch = text[i]
            when {
                ch == '"' && inQuotes && i + 1 < text.length && text[i + 1] == '"' -> { cell.append('"'); i++ }
                ch == '"' -> inQuotes = !inQuotes
                ch == ',' && !inQuotes -> { row += cell.toString(); cell.setLength(0) }
                (ch == '\n' || ch == '\r') && !inQuotes -> {
                    if (ch == '\r' && i + 1 < text.length && text[i + 1] == '\n') i++
                    row += cell.toString(); cell.setLength(0)
                    rows += row; row = mutableListOf()
                }
                else -> cell.append(ch)
            }
            i++
        }
        if (cell.isNotEmpty() || row.isNotEmpty()) { row += cell.toString(); rows += row }
        return rows.filter { it.any { c -> c.isNotEmpty() } }
    }

    private fun columnName(index: Int): String {
        var n = index
        val sb = StringBuilder()
        while (true) {
            sb.insert(0, ('A' + (n % 26)))
            n = n / 26 - 1
            if (n < 0) break
        }
        return sb.toString()
    }

    private fun csvEscape(value: String): String =
        if (value.contains(',') || value.contains('"') || value.contains('\n')) "\"${value.replace("\"", "\"\"")}\"" else value

    private fun escapeXml(text: String): String = text
        .replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        .replace("\"", "&quot;").replace("'", "&apos;")
        .filter { it == '\n' || it == '\r' || it == '\t' || it.code >= 32 }

    private fun unescapeXml(text: String): String = text
        .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"")
        .replace("&apos;", "'").replace("&amp;", "&")

    fun formatBytes(bytes: Long): String = when {
        bytes < 1024 -> "$bytes B"
        bytes < 1024 * 1024 -> String.format(Locale.US, "%.1f KB", bytes / 1024.0)
        bytes < 1024L * 1024 * 1024 -> String.format(Locale.US, "%.2f MB", bytes / 1024.0 / 1024.0)
        else -> String.format(Locale.US, "%.2f GB", bytes / 1024.0 / 1024.0 / 1024.0)
    }
}
