import React,{useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {getLegalPreviewDocument,legalPreviewDocuments,LEGAL_PREVIEW_NOTICE,LEGAL_PREVIEW_REVISION,type LegalPreviewId} from '../../src/lib/legal/policy-preview.js';

// Internal, opt-in Test review screen, never an acceptance or deletion action.
export function NativeLegalPreview({language='en'}:{language?:'en'|'hi'}){
 const [selected,setSelected]=useState<LegalPreviewId|null>(null);
 const document=getLegalPreviewDocument(selected),hi=language==='hi';
 const back=hi?'‹ कानूनी दस्तावेज़ों पर वापस जाएँ':'‹ Back to legal review';
 return <View style={styles.container}>
  <Text style={styles.notice} accessibilityLiveRegion="polite">{LEGAL_PREVIEW_NOTICE}</Text>
  {hi&&<Text style={styles.body}>समीक्षा के लिए अंग्रेज़ी प्रारूप। अनुवाद और अंतिम कानूनी मंज़ूरी बाकी है।</Text>}
  <Text style={styles.revision}>Review revision: {LEGAL_PREVIEW_REVISION}</Text>
  {document?<><Pressable accessibilityRole="button" accessibilityLabel={back} style={styles.row} onPress={()=>setSelected(null)}><Text style={styles.label}>{back}</Text></Pressable>
   <Text accessibilityRole="header" style={styles.heading}>{document.title} — draft</Text>
   {document.paragraphs.map((paragraph,index)=><Text key={index} style={styles.body}>{paragraph}</Text>)}
   <Text accessibilityRole="header" style={styles.heading}>Required before publication</Text>
   {document.review.map((item,index)=><Text key={index} style={styles.body}>• {item}</Text>)}
  </>:legalPreviewDocuments.map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title+' — draft'} style={styles.row} onPress={()=>setSelected(item.id)}><Text style={styles.label}>{item.title} — draft</Text></Pressable>)}
 </View>;
}
const styles=StyleSheet.create({container:{gap:12},notice:{color:'#573575',fontWeight:'600',lineHeight:22},revision:{color:'#625a70'},body:{color:'#292431',lineHeight:23,fontSize:16},heading:{fontSize:19,fontWeight:'700',color:'#452779',marginTop:6},row:{minHeight:48,padding:12,justifyContent:'center',borderWidth:1,borderColor:'#e8e1ed',borderRadius:12,backgroundColor:'#fff'},label:{color:'#452779',fontWeight:'600',fontSize:16}});
