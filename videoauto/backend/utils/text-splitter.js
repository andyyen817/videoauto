#!/usr/bin/env node
/**
 * Text Splitting Utility for Video Segments
 * Splits long text into smaller segments for video editing
 */

const fs = require('fs');
const path = require('path');

/**
 * Split text into segments for video editing
 * Supports multiple splitting strategies
 */
class TextSplitter {
    constructor(options = {}) {
        this.maxSegmentLength = options.maxSegmentLength || 200; // characters
        this.minSegmentLength = options.minSegmentLength || 30;
        this.targetSegmentLength = options.targetSegmentLength || 100;
        this.strategy = options.strategy || 'smart'; // 'smart', 'sentence', 'fixed', 'semantic'
    }

    /**
     * Main split function - routes to appropriate strategy
     */
    split(text, options = {}) {
        const config = { ...this, ...options };

        // Clean the text first
        text = this.cleanText(text);

        switch (config.strategy) {
            case 'sentence':
                return this.splitBySentence(text, config);
            case 'fixed':
                return this.splitByFixedLength(text, config);
            case 'semantic':
                return this.splitBySemanticUnits(text, config);
            case 'smart':
            default:
                return this.smartSplit(text, config);
        }
    }

    /**
     * Clean text before splitting
     */
    cleanText(text) {
        return text
            .replace(/\r\n/g, '\n')           // Normalize line endings
            .replace(/\n{3,}/g, '\n\n')        // Max 2 consecutive newlines
            .replace(/[ \t]+/g, ' ')          // Multiple spaces to single space
            .trim();
    }

    /**
     * Smart split - combines multiple strategies
     */
    smartSplit(text, config) {
        const segments = [];

        // First, split by paragraphs
        const paragraphs = text.split(/\n\n+/);

        for (const paragraph of paragraphs) {
            if (!paragraph.trim()) continue;

            // If paragraph is short enough, keep it as is
            if (paragraph.length <= config.maxSegmentLength) {
                segments.push({
                    text: paragraph.trim(),
                    type: 'paragraph',
                    startIndex: segments.length
                });
                continue;
            }

            // For long paragraphs, use semantic splitting
            const semanticSegments = this.splitBySemanticUnits(paragraph, config);
            segments.push(...semanticSegments);
        }

        return this.mergeShortSegments(segments, config);
    }

    /**
     * Split by sentence boundaries
     */
    splitBySentence(text, config) {
        const segments = [];

        // Chinese sentence delimiters
        const sentenceEndings = /[。！？.!?]+/;

        let currentIndex = 0;
        let currentSegment = '';

        const sentences = text.split(sentenceEndings);

        for (let i = 0; i < sentences.length; i++) {
            const sentence = sentences[i].trim();
            if (!sentence) continue;

            const ending = i < sentences.length - 1 ? text.match(sentenceEndings)?.[0] || '' : '';

            // If adding this sentence would exceed max length, push current segment
            if (currentSegment.length + sentence.length > config.maxSegmentLength && currentSegment.length > 0) {
                segments.push({
                    text: currentSegment.trim(),
                    type: 'sentence'
                });
                currentSegment = '';
            }

            currentSegment += sentence + ending;
        }

        if (currentSegment.trim()) {
            segments.push({
                text: currentSegment.trim(),
                type: 'sentence'
            });
        }

        return segments;
    }

    /**
     * Split by semantic units (phrases, clauses)
     */
    splitBySemanticUnits(text, config) {
        const segments = [];

        // Semantic delimiters in Chinese
        const delimiters = /[，,、；;：:]+/;

        // Split by delimiters but keep context
        const parts = text.split(delimiters);

        let currentSegment = '';

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i].trim();
            if (!part) continue;

            const delimiter = i < parts.length - 1 ? text.match(delimiters)?.[0] || '' : '';

            // Check if adding this part would exceed max length
            if (currentSegment.length + part.length > config.maxSegmentLength && currentSegment.length > config.minSegmentLength) {
                segments.push({
                    text: currentSegment.trim(),
                    type: 'semantic'
                });
                currentSegment = '';
            }

            currentSegment += part + delimiter;
        }

        if (currentSegment.trim()) {
            segments.push({
                text: currentSegment.trim(),
                type: 'semantic'
            });
        }

        return this.mergeShortSegments(segments, config);
    }

    /**
     * Split by fixed length
     */
    splitByFixedLength(text, config) {
        const segments = [];
        const length = config.targetSegmentLength;

        for (let i = 0; i < text.length; i += length) {
            let segment = text.substring(i, i + length);

            // Try to end at a word boundary
            if (i + length < text.length) {
                const lastSpace = segment.lastIndexOf(' ');
                const lastNewline = segment.lastIndexOf('\n');

                if (lastNewline > length * 0.7) {
                    segment = segment.substring(0, lastNewline);
                } else if (lastSpace > length * 0.7) {
                    segment = segment.substring(0, lastSpace);
                }
            }

            segments.push({
                text: segment.trim(),
                type: 'fixed'
            });
        }

        return segments;
    }

    /**
     * Merge very short segments with neighbors
     */
    mergeShortSegments(segments, config) {
        if (segments.length === 0) return [];

        const merged = [];
        let currentMerged = segments[0];

        for (let i = 1; i < segments.length; i++) {
            const segment = segments[i];

            // If current merged is too short, add next segment
            if (currentMerged.text.length < config.minSegmentLength) {
                currentMerged.text += segment.text;
                currentMerged.type = 'merged';
            } else {
                merged.push(currentMerged);
                currentMerged = segment;
            }
        }

        if (currentMerged) {
            merged.push(currentMerged);
        }

        return merged;
    }

    /**
     * Calculate segment timing for video editing
     */
    calculateSegmentTiming(segments, totalDuration = 30, speakingRate = 4) {
        // speakingRate: characters per second
        const totalChars = segments.reduce((sum, s) => sum + s.text.length, 0);
        const estimatedTotalTime = totalChars / speakingRate;

        const timeScale = Math.min(totalDuration / estimatedTotalTime, 1); // Scale if too long

        let currentTime = 0;

        return segments.map((segment, index) => {
            const duration = (segment.text.length / speakingRate) * timeScale;
            const start = currentTime;
            const end = currentTime + duration;

            currentTime = end;

            return {
                ...segment,
                index,
                startTime: parseFloat(start.toFixed(2)),
                endTime: parseFloat(end.toFixed(2)),
                duration: parseFloat(duration.toFixed(2)),
                textLength: segment.text.length
            };
        });
    }

    /**
     * Export segments to SRT format
     */
    toSRT(segments) {
        let srt = '';

        segments.forEach((segment, index) => {
            if (segment.startTime !== undefined && segment.endTime !== undefined) {
                srt += `${index + 1}\n`;
                srt += `${this.formatSrtTime(segment.startTime)} --> ${this.formatSrtTime(segment.endTime)}\n`;
                srt += `${segment.text}\n\n`;
            }
        });

        return srt;
    }

    /**
     * Format time for SRT (00:00:00,000)
     */
    formatSrtTime(seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = Math.floor(seconds % 60);
        const millis = Math.floor((seconds % 1) * 1000);

        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
    }

    /**
     * Export segments to JSON
     */
    toJSON(segments) {
        return JSON.stringify(segments, null, 2);
    }

    /**
     * Import segments from JSON
     */
    static fromJSON(jsonString) {
        const data = JSON.parse(jsonString);
        return Array.isArray(data) ? data : [];
    }
}

// Export for use in server
module.exports = TextSplitter;

// CLI interface
if (require.main === module) {
    const args = process.argv.slice(2);

    if (args.length < 2) {
        console.log('Usage: node text-splitter.js <text> <output> [options]');
        console.log('Options:');
        console.log('  --strategy <smart|sentence|fixed|semantic>');
        console.log('  --max-length <characters>');
        console.log('  --target-length <characters>');
        console.log('  --output-format <json|srt>');
        process.exit(1);
    }

    const text = args[0];
    const outputFile = args[1];

    const options = {
        strategy: 'smart',
        maxSegmentLength: 200,
        targetSegmentLength: 100,
        outputFormat: 'json'
    };

    // Parse options
    for (let i = 2; i < args.length; i++) {
        if (args[i] === '--strategy' && args[i + 1]) {
            options.strategy = args[++i];
        } else if (args[i] === '--max-length' && args[i + 1]) {
            options.maxSegmentLength = parseInt(args[++i]);
        } else if (args[i] === '--target-length' && args[i + 1]) {
            options.targetSegmentLength = parseInt(args[++i]);
        } else if (args[i] === '--output-format' && args[i + 1]) {
            options.outputFormat = args[++i];
        }
    }

    const splitter = new TextSplitter(options);
    const segments = splitter.split(text);
    const segmentsWithTiming = splitter.calculateSegmentTiming(segments);

    let output;
    if (options.outputFormat === 'srt') {
        output = splitter.toSRT(segmentsWithTiming);
    } else {
        output = JSON.stringify({
            strategy: options.strategy,
            totalSegments: segments.length,
            totalDuration: segmentsWithTiming[segmentsWithTiming.length - 1]?.endTime || 0,
            segments: segmentsWithTiming
        }, null, 2);
    }

    fs.writeFileSync(outputFile, output, 'utf8');
    console.log(`✅ Split into ${segments.length} segments, saved to ${outputFile}`);
}
