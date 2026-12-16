# AI Rules for Arti Millo Preventivatore

## Tech Stack

- **Frontend Framework**: React with TypeScript for type-safe component development
- **Routing**: React Router for client-side navigation, with all routes defined in `src/App.tsx`
- **Styling**: Tailwind CSS for responsive, utility-first styling with extensive use of classes for layout, spacing, colors, and design
- **UI Components**: shadcn/ui library for pre-built, accessible components (all components and Radix UI dependencies are pre-installed)
- **Icons**: Lucide React for consistent, scalable iconography throughout the app
- **PDF Generation**: jsPDF and jsPDF AutoTable for creating professional PDF quotes, with QRCode for generating QR codes in PDFs
- **State Management**: React hooks (useState, useEffect, etc.) for local state; localStorage for data persistence
- **Build Tool**: Vite for fast development and production builds
- **Mobile-First**: Responsive design principles with Tailwind CSS ensuring optimal mobile experience

## Library Usage Rules

### Core Libraries (Always Use)
- **React & TypeScript**: All components must be written in TypeScript with proper typing. Use functional components with hooks.
- **Tailwind CSS**: Mandatory for all styling. Utilize Tailwind classes extensively for responsive design, spacing, colors, typography, and animations. Avoid custom CSS unless absolutely necessary.
- **shadcn/ui**: Use pre-built shadcn/ui components for buttons, inputs, modals, etc. Do not edit these files; create new components if customization is needed.
- **Lucide React**: Exclusive icon library. Import and use icons from lucide-react for all UI elements.
- **React Router**: For navigation between screens/pages. Keep all route definitions in `src/App.tsx`.

### File Organization
- **Source Code**: All code must be in the `src/` folder.
- **Pages**: Place page components in `src/pages/` (e.g., `src/pages/Index.tsx` for the main page).
- **Components**: Place reusable components in `src/components/`.
- **Main Page**: Always update `src/pages/Index.tsx` to include new components for visibility.
- **Component Creation**: Create a new file for every new component or hook. Never add new components to existing files. Aim for components under 100 lines of code; refactor larger ones.

### Specific Functionality Rules
- **PDF Generation**: Use jsPDF and jsPDF AutoTable for PDF creation. Include QRCode for generating QR codes in PDFs (e.g., for portfolio links).
- **Notifications**: Use toast components (from shadcn/ui or react-hot-toast if installed) for user feedback on important events.
- **Error Handling**: Do not catch errors with try/catch blocks unless specifically requested. Let errors bubble up for debugging.
- **Data Persistence**: Use localStorage for client-side data storage. For server-side features (auth, database), instruct the user to add Supabase integration.
- **Responsive Design**: All components must be mobile-first and fully responsive using Tailwind CSS breakpoints.

### Development Guidelines
- **Simplicity**: Keep code simple and elegant. Avoid overengineering, complex error handling, or unnecessary abstractions.
- **Imports**: Only import files/modules that exist. Create new files immediately if needed before using them.
- **Third-Party Packages**: Only install packages via npm if not already available. Use shadcn/ui for UI needs instead of installing additional libraries.
- **Code Formatting**: Follow existing code style and conventions. Use consistent naming and structure.
- **Testing**: No specific testing framework required; focus on functional, error-free code.

### Restrictions
- **No Markdown Code Blocks**: Never use ``` for code output; always use proper file creation tags.
- **No Custom CSS**: Avoid writing custom CSS; rely on Tailwind classes.
- **No Over-Engineering**: Do not add complex fallback mechanisms, advanced error handling, or TODO comments unless requested.
- **Mobile Optimization**: Ensure all new features work seamlessly on mobile devices.

### Integration Requirements
- **Supabase**: For any features requiring authentication, database, or server-side functions (e.g., API keys, secrets), instruct the user to add Supabase integration using the provided UI button.