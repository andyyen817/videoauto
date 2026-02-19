# Data Directory Integration Documentation

## Overview

This document describes the data directory structure and how it's integrated with the React frontend.

## Data Directory Structure

The data directory is located at `E:\AIProject\Video-Materials-AutoGEN-Workstation\data` and contains two main subdirectories:

### 1. Projects Directory (`data/projects/`)

Each project has its own subdirectory with the following structure:

```
data/projects/
├── 微塑料/
│   ├── analysis/
│   │   ├── tags.json              # AI-generated tags for each segment
│   │   ├── match_result.json      # Matched materials for video creation
│   │   └── segments_info.json     # Complete segment metadata
│   ├── segments/
│   │   ├── segment_001.mp4        # Video segment files
│   │   ├── segment_001_thumb.jpg  # Thumbnail images
│   │   ├── segment_002.mp4
│   │   ├── segment_002_thumb.jpg
│   │   └── ...
│   ├── digital_humans/
│   │   └── _index.json            # Digital human assets index
│   ├── output/
│   │   ├── mixed_video.mp4        # Generated videos
│   │   └── final_with_subtitles.mp4
│   ├── subtitles/
│   │   ├── final.srt              # Subtitle files
│   │   └── final.ass
│   └── uploads/
│       └── source_video.mp4       # Original uploaded videos
├── 别墅净水/
│   ├── source/
│   ├── analysis/
│   ├── tts/                       # Text-to-speech audio files
│   └── ...
└── ...
```

### 2. Materials Directory (`data/materials/`)

Shared materials library:

```
data/materials/
└── xhs/                           # Xiaohongshu (小红书) materials
    └── library/
        └── index.json             # Index of downloaded XHS videos
```

## Key Data Files

### segments_info.json

Contains complete metadata about video segments:

```json
{
  "videoPath": "data\\projects\\微塑料\\uploads\\source_video.mp4",
  "totalDuration": 190.473288,
  "threshold": 27,
  "segments": [
    {
      "id": 1,
      "path": "data\\projects\\微塑料\\segments\\segment_001.mp4",
      "thumbnail": "data\\projects\\微塑料\\segments\\segment_001_thumb.jpg",
      "startTime": 0,
      "endTime": 3.933,
      "duration": 3.933,
      "keyframeAligned": true
    }
  ]
}
```

### tags.json

AI-generated tags for intelligent material matching:

```json
{
  "taggedSegments": [
    {
      "id": 1,
      "path": "data\\projects\\微塑料\\segments\\segment_001.mp4",
      "thumbnail": "data\\projects\\微塑料\\segments\\segment_001_thumb.jpg",
      "duration": 10,
      "startTime": 0,
      "endTime": 10,
      "tags": [
        {
          "label": "产品展示",
          "confidence": 0.5
        },
        {
          "label": "用户体验",
          "confidence": 0.39
        }
      ],
      "primaryTag": "产品展示"
    }
  ],
  "tagDistribution": {
    "产品展示": 15.4,
    "使用场景": 7.7,
    "细节特写": 15.4
  }
}
```

### match_result.json

Matched materials for video creation based on marketing requirements:

```json
{
  "marketingTitle": "微塑料对人体的影响",
  "marketingDirection": "产品介绍",
  "targetDuration": 30,
  "targetPlatform": "douyin",
  "matchedMaterials": [
    {
      "id": 8,
      "path": "data\\projects\\微塑料\\segments\\segment_008.mp4",
      "thumbnail": "data\\projects\\微塑料\\segments\\segment_008_thumb.jpg",
      "duration": 10,
      "similarity": 0.88,
      "primaryTag": "包装展示",
      "suggestedOrder": 1,
      "role": "opening"
    }
  ]
}
```

## Frontend Integration

### Services Layer

#### projectsService.ts

Handles project CRUD operations:

- `getProjects()`: Fetches all projects from `/api/projects/list`
- `createProject(name, description)`: Creates a new project
- `updateProject(projectPath, updates)`: Updates project settings
- `deleteProject(projectPath)`: Deletes a project

#### materialsService.ts

Handles material/segment operations:

- `getSegments(projectPath)`: Fetches segments for a specific project
- `deleteSegment(segmentId)`: Deletes a segment
- `getThumbnailUrl(thumbnailPath)`: Generates thumbnail URL
- `getVideoUrl(videoPath)`: Generates video URL

### Hooks Layer

#### useProjects.ts

React hook for project management:

```typescript
const {
  projects,           // Array of all projects
  loading,            // Loading state
  error,              // Error message
  createProject,      // Function to create project
  updateProject,      // Function to update project
  deleteProject,      // Function to delete project
  refreshProjects,    // Function to reload projects
} = useProjects();
```

#### useMaterials.ts

React hook for materials management:

```typescript
const {
  materials,          // Filtered materials
  allMaterials,       // All materials
  loading,            // Loading state
  error,              // Error message
  labels,             // Unique labels/tags
  selectedLabel,      // Currently selected filter
  setSelectedLabel,   // Set label filter
  loadMaterials,      // Reload materials
  deleteMaterial,     // Delete a material
} = useMaterials(projectPath);
```

### Component Integration

#### App.tsx

Main application component that:
1. Loads projects using `useProjects()` hook
2. Manages active project selection
3. Passes project data to Sidebar and Workspace components

```typescript
function App() {
  const { projects, loading, error, createProject, updateProject } = useProjects();
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  // Auto-select first project when loaded
  useEffect(() => {
    if (!loading && projects.length > 0 && !activeProjectId) {
      setActiveProjectId(projects[0].id);
    }
  }, [loading, projects, activeProjectId]);

  // ...
}
```

#### MaterialsLibrary.tsx

Materials library component that:
1. Receives project from parent Workspace component
2. Loads materials using `useMaterials(project.path)` hook
3. Displays materials with filtering by tags
4. Shows thumbnails and video previews

## API Endpoints

### Projects API

- `GET /api/projects/list` - Get all projects
- `POST /api/projects/create` - Create new project
- `POST /api/projects/update-settings` - Update project settings
- `DELETE /api/projects/delete?path=<projectPath>` - Delete project

### Materials API

- `GET /api/library/segments?projectPath=<path>` - Get segments for project
- `DELETE /api/library/segments/<id>` - Delete segment
- `GET /api/library/thumbnail?path=<path>` - Get thumbnail image
- `GET /api/library/segment-file?path=<path>` - Get video file

## Data Flow

1. **Application Start**
   - App.tsx calls `useProjects()` hook
   - Hook calls `projectsService.getProjects()`
   - Service makes API request to `/api/projects/list`
   - Server scans `data/projects/` directory
   - Returns list of projects with metadata

2. **Project Selection**
   - User selects project in Sidebar
   - App.tsx updates `activeProjectId`
   - Workspace component receives active project
   - MaterialsLibrary receives project prop

3. **Materials Loading**
   - MaterialsLibrary calls `useMaterials(project.path)`
   - Hook calls `materialsService.getSegments(projectPath)`
   - Service makes API request to `/api/library/segments?projectPath=...`
   - Server reads project's segments and tags data
   - Returns segments with tags and metadata
   - Materials are displayed with filtering options

4. **Material Display**
   - Each material shows thumbnail via `/api/library/thumbnail?path=...`
   - Clicking material shows video via `/api/library/segment-file?path=...`
   - Tags are displayed for filtering

## Type Definitions

### Project Type

```typescript
interface Project {
  id: string;
  name: string;
  path: string;
  description?: string;
  settings?: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

interface ProjectSettings {
  topic?: string;
  keywords?: string;
  productInfo?: string;
  theme?: string;
  targetDuration?: number;
}
```

### Material Type

```typescript
interface Material {
  id: string;
  label: string;              // Primary tag/category
  description: string;
  duration: number;
  path: string;
  thumbnail: string;
  width: number;
  height: number;
  aspectRatio: string;
  videoType: 'horizontal' | 'vertical';
  source: 'upload' | 'xiaohongshu';
  createdAt: string;
}
```

## Testing the Integration

1. **Start the backend server:**
   ```bash
   node server.js
   ```

2. **Start the frontend dev server:**
   ```bash
   cd frontend
   npm run dev
   ```

3. **Verify projects load:**
   - Open http://localhost:5173
   - Check that projects from `data/projects/` appear in sidebar
   - Select a project

4. **Verify materials load:**
   - After selecting a project, materials should load
   - Check that thumbnails display correctly
   - Click on a material to view video
   - Test tag filtering

## Troubleshooting

### Projects not loading

- Check that `data/projects/` directory exists
- Verify backend server is running on port 8765
- Check browser console for API errors
- Verify CORS is properly configured

### Materials not loading

- Check that project has `segments/` directory
- Verify `analysis/tags.json` or `analysis/segments_info.json` exists
- Check that segment files (.mp4) and thumbnails (.jpg) exist
- Verify file paths in JSON files are correct

### Thumbnails not displaying

- Check that thumbnail files exist in `segments/` directory
- Verify `/api/library/thumbnail` endpoint is working
- Check browser network tab for 404 errors
- Ensure file paths use correct separators (Windows: `\\`, Unix: `/`)

## Future Enhancements

1. **Real-time updates**: Add WebSocket support for live project updates
2. **Batch operations**: Support selecting and operating on multiple materials
3. **Advanced filtering**: Add duration, date, and multi-tag filtering
4. **Search functionality**: Full-text search across materials
5. **Project templates**: Pre-configured project structures
6. **Material preview**: Inline video preview without modal
7. **Drag-and-drop**: Reorder materials and create sequences
8. **Export/Import**: Backup and restore project data
