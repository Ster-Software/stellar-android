// The icon for each kind of device (Android Studio's categories), the same in the sidebar, the wizard and the panel.
export const KIND_ICON = {
  phone: 'Smartphone', tablet: 'Tablet', wear: 'Watch', desktop: 'Computer', tv: 'Tv', automotive: 'Car', legacy: 'Smartphone',
};

export const kindIcon = (kind) => KIND_ICON[kind] || 'Smartphone';
