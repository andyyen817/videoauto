# Design System Quick Reference

## Color Usage Guide

### When to Use Each Color

#### Backgrounds
```tsx
// Main page background
className="bg-white"

// Card/surface background
className="bg-notion-surface"

// Hover state background
className="hover:bg-notion-hover"

// Active/selected state
className="bg-notion-active"
```

#### Text
```tsx
// Primary text (headings, important content)
className="text-notion-text-primary"

// Secondary text (descriptions, labels)
className="text-notion-text-secondary"

// Tertiary text (hints, metadata)
className="text-notion-text-tertiary"

// Placeholder text
className="text-notion-text-placeholder"
```

#### Borders
```tsx
// Main borders (cards, dividers)
className="border-notion-border"

// Light borders (subtle divisions)
className="border-notion-border-light"
```

#### Accents
```tsx
// Primary action buttons
className="bg-notion-accent text-white"

// Accent hover state
className="hover:bg-notion-accent-hover"

// Light accent background
className="bg-notion-accent-light"
```

## Typography Scale

### Headings
```tsx
// Page title (40px)
<h1 className="text-[2.5rem] font-bold tracking-tight">

// Section heading (24px)
<h2 className="text-2xl font-semibold tracking-tight">

// Subsection heading (20px)
<h3 className="text-xl font-semibold">
```

### Body Text
```tsx
// Large body (17px)
<p className="text-lg leading-relaxed">

// Default body (15px)
<p className="text-base">

// Small text (14px)
<span className="text-sm">

// Tiny text (12px)
<span className="text-xs">
```

## Spacing System

### Padding/Margin Scale
- **xs**: 0.5 (2px)
- **sm**: 1 (4px)
- **base**: 2 (8px)
- **md**: 3 (12px)
- **lg**: 4 (16px)
- **xl**: 5 (20px)
- **2xl**: 6 (24px)

### Common Patterns
```tsx
// Card padding
className="p-3.5"  // 14px

// Section spacing
className="mb-10"  // 40px

// Button padding
className="px-4 py-2"  // 16px x 8px

// Icon gap
className="gap-2.5"  // 10px
```

## Component Patterns

### Button Variants
```tsx
// Primary button
<button className="notion-button">
  Primary Action
</button>

// Secondary button
<button className="notion-button-secondary">
  Secondary Action
</button>

// Accent button
<button className="notion-button-accent">
  Accent Action
</button>

// Icon button
<button className="p-1.5 hover:bg-notion-hover rounded-md transition-all duration-150">
  <Icon size={16} />
</button>
```

### Input Fields
```tsx
<input
  type="text"
  className="notion-input"
  placeholder="Enter text..."
/>
```

### Cards
```tsx
<div className="notion-card">
  {/* Card content */}
</div>

// Or custom card
<div className="bg-white rounded-lg border border-notion-border-light hover:shadow-notion transition-all duration-150">
  {/* Card content */}
</div>
```

### Badges
```tsx
<span className="notion-badge">
  Badge Text
</span>

// Or custom badge
<span className="px-2 py-1 bg-notion-surface text-notion-text-secondary rounded-md text-xs font-medium">
  Custom Badge
</span>
```

### Modals
```tsx
<div className="notion-backdrop" onClick={onClose}>
  <div className="notion-modal" onClick={(e) => e.stopPropagation()}>
    {/* Modal content */}
  </div>
</div>
```

## Animation Patterns

### Hover Effects
```tsx
// Background color change
className="hover:bg-notion-hover transition-colors duration-150"

// Text color change
className="hover:text-notion-text-primary transition-colors duration-150"

// Scale on hover
className="hover:scale-110 transition-transform duration-150"

// Shadow on hover
className="hover:shadow-notion transition-shadow duration-150"
```

### Active States
```tsx
// Button press
className="active:scale-[0.98]"

// Background change
className="active:bg-notion-active"
```

### Entrance Animations
```tsx
// Fade in
className="animate-fade-in"

// Slide up
className="animate-slide-up"

// Scale in
className="animate-scale-in"
```

## Icon Guidelines

### Icon Sizes
```tsx
// Small icons (buttons, inline)
<Icon size={14} />

// Medium icons (default)
<Icon size={16} />

// Large icons (headings)
<Icon size={20} />

// Extra large icons (empty states)
<Icon size={32} />
```

### Icon Colors
```tsx
// Primary icon
className="text-notion-text-primary"

// Secondary icon
className="text-notion-text-secondary"

// Tertiary icon
className="text-notion-text-tertiary"

// Accent icon
className="text-notion-accent"
```

## Shadow Usage

### When to Use Shadows
```tsx
// Subtle elevation (cards)
className="shadow-notion"

// Medium elevation (dropdowns)
className="shadow-notion-md"

// High elevation (modals)
className="shadow-notion-lg"

// Maximum elevation (overlays)
className="shadow-notion-xl"
```

## Border Radius

### Standard Radii
```tsx
// Small radius (badges, buttons)
className="rounded-md"  // 6px

// Medium radius (cards)
className="rounded-lg"  // 8px

// Large radius (modals)
className="rounded-xl"  // 12px

// Full radius (avatars)
className="rounded-full"
```

## Transition Timing

### Duration Guidelines
```tsx
// Fast (hover states)
className="duration-150"  // 150ms

// Medium (default)
className="duration-200"  // 200ms

// Slow (complex animations)
className="duration-300"  // 300ms
```

### Easing Functions
- **ease-out**: Default for most transitions
- **ease-in-out**: For reversible animations
- **ease-in**: For exit animations

## Responsive Breakpoints

### Tailwind Breakpoints
```tsx
// Mobile first approach
className="text-sm sm:text-base md:text-lg lg:text-xl"

// Breakpoint values:
// sm: 640px
// md: 768px
// lg: 1024px
// xl: 1280px
// 2xl: 1536px
```

## Common Patterns

### Inline Editable Text
```tsx
<h1
  className="notion-editable"
  contentEditable
  suppressContentEditableWarning
  onBlur={handleSave}
>
  {text}
</h1>
```

### Hover Menu
```tsx
<div className="group">
  <div className="notion-hover-menu">
    {/* Menu content */}
  </div>
</div>
```

### Loading State
```tsx
<div className="flex items-center justify-center py-16">
  <Loader2 className="animate-spin text-notion-text-tertiary" size={32} />
</div>
```

### Empty State
```tsx
<div className="text-center py-16">
  <div className="text-notion-text-tertiary mb-4 text-base">
    No items found
  </div>
  <button className="text-notion-accent hover:underline">
    Add your first item
  </button>
</div>
```

### Error State
```tsx
<div className="flex items-center gap-2.5 text-red-600 bg-red-50 p-4 rounded-lg border border-red-100">
  <AlertCircle size={20} />
  <span className="text-sm">Error message</span>
</div>
```

## Accessibility Checklist

### Interactive Elements
- [ ] Use semantic HTML (`<button>`, `<a>`, etc.)
- [ ] Add `aria-label` for icon-only buttons
- [ ] Include focus states (`:focus-visible`)
- [ ] Support keyboard navigation
- [ ] Add `aria-expanded` for collapsible sections

### Color Contrast
- [ ] Text meets WCAG AA standards (4.5:1)
- [ ] Interactive elements are distinguishable
- [ ] Focus indicators are visible

### Keyboard Support
- [ ] Tab navigation works
- [ ] Enter/Space activates buttons
- [ ] Escape closes modals
- [ ] Arrow keys for lists (optional)

## Performance Tips

### Optimization
1. Use `transition-all` sparingly (specify properties)
2. Avoid animating `width` or `height` (use `transform`)
3. Use `will-change` for complex animations
4. Debounce expensive operations
5. Lazy load images and videos

### Example
```tsx
// Bad
className="transition-all duration-300"

// Good
className="transition-colors duration-150"
```

## Common Mistakes to Avoid

### Don't
❌ Use arbitrary colors outside the design system
❌ Mix different transition durations randomly
❌ Forget hover states on interactive elements
❌ Use heavy shadows or borders
❌ Animate too many properties at once
❌ Use `div` when `button` is appropriate

### Do
✅ Use design system colors consistently
✅ Keep transitions fast (150-300ms)
✅ Provide visual feedback for all interactions
✅ Use subtle shadows for depth
✅ Animate specific properties
✅ Use semantic HTML elements

## Quick Copy-Paste Snippets

### Standard Card
```tsx
<div className="bg-white rounded-lg border border-notion-border-light hover:shadow-notion transition-all duration-150 p-4">
  {/* Content */}
</div>
```

### Icon Button
```tsx
<button className="p-1.5 hover:bg-notion-hover rounded-md transition-all duration-150 text-notion-text-secondary hover:text-notion-text-primary">
  <Icon size={16} />
</button>
```

### Filter Button
```tsx
<button className={`px-3.5 py-2 text-sm rounded-md font-medium transition-all duration-150 ${
  isActive
    ? 'bg-notion-text-primary text-white shadow-notion'
    : 'bg-notion-surface text-notion-text-secondary hover:bg-notion-hover border border-notion-border-light'
}`}>
  Label
</button>
```

### Section Divider
```tsx
<div className="notion-divider" />
```

### Keyboard Shortcut
```tsx
<kbd className="px-1.5 py-0.5 bg-notion-surface border border-notion-border rounded text-xs font-mono">
  /
</kbd>
```

---

**Remember**: The goal is to create a clean, minimal, and sophisticated interface that feels like Notion. When in doubt, choose the more subtle option.
