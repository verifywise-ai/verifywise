import type { ArticleContent } from '../../contentTypes';

export const entityGraphContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The entity graph gives you an interactive view of how entities in your governance system relate to each other. You can see connections between use cases, models, vendors, risks and compliance frameworks at a glance.',
    },
    {
      type: 'paragraph',
      text: 'Your governance data shows up as a network diagram. Each entity is a node, and lines between them show their relationships. Click, drag and zoom to explore.',
    },
    {
      type: 'heading',
      id: 'accessing',
      level: 2,
      text: 'Accessing the entity graph',
    },
    {
      type: 'paragraph',
      text: 'You can open the entity graph with the **View relationships** icon (hover it to see the label), available on:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Model inventory rows' },
        { text: 'Vendor rows' },
        { text: 'Risk rows' },
        { text: 'Use case rows' },
        { text: 'Use case cards' },
      ],
    },
    {
      type: 'paragraph',
      text: 'When you click this button, the graph opens in a large modal, centered on the selected entity.',
    },
    {
      type: 'heading',
      id: 'entity-types',
      level: 2,
      text: 'Entity types',
    },
    {
      type: 'paragraph',
      text: 'The graph displays six types of entities, each with its own color:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Use cases', text: 'Your AI projects and initiatives' },
        { bold: 'Models', text: 'AI/ML models in your inventory' },
        { bold: 'Vendors', text: 'Third-party AI service providers' },
        { bold: 'Risks', text: 'Identified project and vendor risks' },
        { bold: 'Evidence', text: 'Supporting documentation and files' },
        { bold: 'Frameworks', text: 'Compliance frameworks (EU AI Act, ISO, etc.)' },
      ],
    },
    {
      type: 'heading',
      id: 'filtering',
      level: 2,
      text: 'Filtering entities',
    },
    {
      type: 'paragraph',
      text: 'Use the toggle buttons in the top-left panel to show or hide specific entity types. By default, use cases, models, vendors and risks are visible.',
    },
    {
      type: 'heading',
      id: 'search',
      level: 2,
      text: 'Search',
    },
    {
      type: 'paragraph',
      text: 'Type in the search box to filter entities by name. The search updates as you type.',
    },
    {
      type: 'heading',
      id: 'problems-filter',
      level: 2,
      text: 'Show problems only',
    },
    {
      type: 'paragraph',
      text: 'Turn on **Show problems only** to keep only high and critical risks and the use cases, models and vendors linked to one. Evidence and frameworks are hidden while it is on.',
    },
    {
      type: 'paragraph',
      text: 'A notification appears explaining what the filter shows.',
    },
    {
      type: 'heading',
      id: 'entity-details',
      level: 2,
      text: 'Entity details',
    },
    {
      type: 'paragraph',
      text: 'Click any entity node to open the detail sidebar on the right. The sidebar displays:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Entity name and type' },
        { text: 'Status or risk level' },
        { text: 'Key details (owner, dates, descriptions)' },
        { text: 'Connected entities with quick navigation' },
      ],
    },
    {
      type: 'heading',
      id: 'navigation',
      level: 2,
      text: 'Navigation',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Pan', text: 'Click and drag the background' },
        { bold: 'Zoom', text: 'Scroll or use the zoom controls (bottom-left)' },
        { bold: 'Mini-map', text: 'Use the overview in the bottom-right corner' },
        { bold: 'Navigate to entity', text: 'Click a connected entity in the sidebar to focus on it' },
        { bold: 'Go to full page', text: 'Click "Go to [entity]" to open the entity\'s dedicated page' },
      ],
    },
    {
      type: 'heading',
      id: 'relationships',
      level: 2,
      text: 'Understanding relationships',
    },
    {
      type: 'paragraph',
      text: 'Lines between entities represent their connections:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Model → Use case', text: 'Labeled "used by"; the model is used by this use case' },
        { bold: 'Vendor → Use case', text: 'Labeled "supplies"; the vendor supplies this use case' },
        { bold: 'Risk → Entity', text: 'Labeled "affects"; the risk affects this use case, model or vendor' },
        { bold: 'Model → Framework', text: 'Labeled "complies with"; the model complies with this framework' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Tips',
      text: 'When the graph opens from a specific entity, that entity is highlighted with an orange border. Hover over any node to see additional details in a tooltip. The statistics bar shows how many entities and relationships are currently visible. Drag nodes to rearrange the graph layout.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-governance',
          articleId: 'model-inventory',
          title: 'Model inventory',
          description: 'Register and manage AI models in your inventory',
        },
        {
          collectionId: 'risk-management',
          articleId: 'vendor-management',
          title: 'Vendor management',
          description: 'Manage third-party AI vendors and their risks',
        },
        {
          collectionId: 'risk-management',
          articleId: 'risk-assessment',
          title: 'Risk assessment',
          description: 'Evaluate risks tied to your AI systems',
        },
      ],
    },
  ],
};
