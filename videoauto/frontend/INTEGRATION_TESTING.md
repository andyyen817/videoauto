# Integration Testing Guide

## Prerequisites

1. Backend server running on port 8765
2. Frontend dev server running on port 5173
3. Data directory with at least one project

## Manual Testing Steps

### 1. Test Projects Loading

**Expected Behavior:**
- Projects from `data/projects/` directory should appear in the sidebar
- Each project should show its name and creation date
- First project should be auto-selected

**Steps:**
1. Open http://localhost:5173
2. Check sidebar for project list
3. Verify project names match directory names
4. Confirm first project is highlighted

**Troubleshooting:**
- If no projects appear, check browser console for errors
- Verify backend is running: `curl http://localhost:8765/api/projects/list`
- Check that `data/projects/` directory exists and contains subdirectories

### 2. Test Project Selection

**Expected Behavior:**
- Clicking a project should highlight it
- Workspace should update to show selected project
- Materials should load for the selected project

**Steps:**
1. Click on different projects in sidebar
2. Verify active project changes
3. Check that workspace title updates
4. Confirm materials reload for each project

### 3. Test Materials Loading

**Expected Behavior:**
- Materials should load when project is selected
- Thumbnails should display correctly
- Tags/labels should appear for filtering
- Material count should be accurate

**Steps:**
1. Select a project with materials (e.g., "微塑料")
2. Wait for materials to load
3. Verify thumbnails display
4. Check that tags appear in filter dropdown
5. Confirm material count matches actual segments

**Troubleshooting:**
- If materials don't load, check: `/api/library/segments?projectPath=<path>`
- Verify project has `segments/` directory with video files
- Check that `analysis/tags.json` or `analysis/segments_info.json` exists
- Look for CORS errors in browser console

### 4. Test Material Filtering

**Expected Behavior:**
- Clicking a tag should filter materials
- Only materials with selected tag should display
- "All" option should show all materials

**Steps:**
1. Click on a tag in the filter dropdown
2. Verify only matching materials display
3. Click "All" to show all materials again
4. Try different tags

### 5. Test Material Preview

**Expected Behavior:**
- Clicking a material should open detail view
- Video should play in preview
- Material metadata should display

**Steps:**
1. Click on a material card
2. Verify detail view opens
3. Check that video plays
4. Confirm metadata is correct

### 6. Test Project Creation

**Expected Behavior:**
- Clicking "New Project" should create a project
- New project should appear in sidebar
- New project should be auto-selected

**Steps:**
1. Click "+ New Project" button
2. Verify new project appears in sidebar
3. Check that it's selected
4. Confirm project directory is created in `data/projects/`

### 7. Test Project Settings Update

**Expected Behavior:**
- Updating project description should save
- Changes should persist after refresh

**Steps:**
1. Select a project
2. Update project description in settings
3. Refresh the page
4. Verify changes are saved

## Automated API Testing

### Test Projects API

```bash
# Get projects list
curl http://localhost:8765/api/projects/list

# Expected response:
# {
#   "success": true,
#   "projects": [
#     {
#       "name": "微塑料",
#       "path": "./data/projects/微塑料",
#       "createdAt": "2026-01-25T...",
#       "settings": {}
#     }
#   ]
# }
```

### Test Materials API

```bash
# Get segments for a project
curl "http://localhost:8765/api/library/segments?projectPath=./data/projects/微塑料"

# Expected response:
# {
#   "success": true,
#   "segments": [
#     {
#       "id": 1,
#       "path": "data\\projects\\微塑料\\segments\\segment_001.mp4",
#       "thumbnail": "data\\projects\\微塑料\\segments\\segment_001_thumb.jpg",
#       "duration": 3.933,
#       "primaryTag": "产品展示",
#       "tags": [...]
#     }
#   ]
# }
```

### Test Thumbnail API

```bash
# Get thumbnail (should return image)
curl "http://localhost:8765/api/library/thumbnail?path=data/projects/微塑料/segments/segment_001_thumb.jpg" --output test_thumb.jpg

# Verify image file was created
ls -lh test_thumb.jpg
```

### Test Video API

```bash
# Get video file (should return video)
curl "http://localhost:8765/api/library/segment-file?path=data/projects/微塑料/segments/segment_001.mp4" --output test_video.mp4

# Verify video file was created
ls -lh test_video.mp4
```

## Browser Console Testing

Open browser console (F12) and run:

```javascript
// Test projects API
fetch('http://localhost:8765/api/projects/list')
  .then(r => r.json())
  .then(console.log);

// Test materials API
fetch('http://localhost:8765/api/library/segments?projectPath=./data/projects/微塑料')
  .then(r => r.json())
  .then(console.log);
```

## Common Issues and Solutions

### Issue: CORS Error

**Symptom:** Browser console shows CORS policy error

**Solution:**
- Verify backend server has CORS headers enabled
- Check that frontend is making requests to correct port (8765)
- Ensure `Access-Control-Allow-Origin` header is set

### Issue: 404 Not Found for thumbnails

**Symptom:** Thumbnails show broken image icon

**Solution:**
- Check that thumbnail files exist in segments directory
- Verify file paths in JSON files are correct
- Ensure path encoding is correct in URL

### Issue: Projects not loading

**Symptom:** Sidebar shows "Loading..." indefinitely

**Solution:**
- Check backend server is running
- Verify `/api/projects/list` endpoint works
- Check browser console for JavaScript errors
- Verify `data/projects/` directory exists

### Issue: Materials not loading

**Symptom:** Materials section shows empty or loading state

**Solution:**
- Verify project has segments directory
- Check that `analysis/tags.json` or `segments_info.json` exists
- Ensure segment files (.mp4) exist
- Check API response in network tab

### Issue: Video won't play

**Symptom:** Video preview shows error or black screen

**Solution:**
- Verify video file exists and is valid
- Check that video codec is supported by browser
- Ensure `/api/library/segment-file` endpoint works
- Try opening video URL directly in browser

## Performance Testing

### Load Time Benchmarks

- Projects list should load in < 500ms
- Materials list should load in < 1s
- Thumbnail images should load in < 200ms each
- Video preview should start in < 1s

### Stress Testing

1. **Many Projects:** Test with 50+ projects
2. **Many Materials:** Test project with 100+ segments
3. **Large Videos:** Test with 4K video files
4. **Rapid Switching:** Quickly switch between projects

## Success Criteria

✅ All projects from data directory appear in sidebar
✅ Selecting project loads its materials
✅ Thumbnails display correctly
✅ Videos play in preview
✅ Tag filtering works
✅ Creating new project works
✅ Updating project settings persists
✅ No console errors
✅ Reasonable load times (< 2s for initial load)

## Next Steps After Testing

1. Fix any issues found during testing
2. Add error handling for edge cases
3. Implement loading states and skeletons
4. Add user feedback (toasts, notifications)
5. Optimize performance for large datasets
6. Add unit and integration tests
7. Document any API changes
