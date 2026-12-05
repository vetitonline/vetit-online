import React,{useState} from 'react';
import {Image} from 'expo-image';
import {Text,View,type StyleProp,type ImageStyle,type ViewStyle} from 'react-native';
type Props={asset?:number;uri?:string|null;label:string;fallback:string;style:StyleProp<ImageStyle>;fallbackStyle?:StyleProp<ViewStyle>;testID?:string;onImageLoad?:()=>void};
const placeholderStyle:ViewStyle={alignItems:'center',justifyContent:'center'};
// A changed source starts a new attempt so a stale error cannot hide its image.
export function ProductPhoto(props:Props){return <PhotoAttempt key={props.asset??props.uri??'placeholder'} {...props}/>;}
export function PhotoAttempt({asset,uri,label,fallback,style,fallbackStyle,testID,onImageLoad}:Props){
 const [status,setStatus]=useState<'loading'|'loaded'|'failed'>('loading');
 const source=asset??(uri?{uri}:null);
 return source!==null&&status!=='failed'?<Image source={source} style={style} contentFit="cover" accessible accessibilityLabel={label}
  testID={status==='loaded'?testID:undefined} onLoad={()=>{if(testID)setStatus('loaded');onImageLoad?.();}} onError={()=>setStatus('failed')}/>
  :<View style={[placeholderStyle,style as StyleProp<ViewStyle>,fallbackStyle]} accessibilityLabel={fallback}><Text style={{textAlign:'center'}}>{fallback}</Text></View>;
}
